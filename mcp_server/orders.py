"""Grocery order flow with two safeguards built in.

1. Approval. Drafting an order never places it. A six-digit approval code goes to
   the primary caregiver's outbox, not to whoever asked. The order is placed only
   when that code is entered, it expires after 15 minutes, and three wrong codes
   cancel it.
2. Limits. A single order and the total per day are capped. Both are checked when
   the order is drafted and again before it is placed.

Payment details never pass through this module. The store handles checkout.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
import uuid
from pathlib import Path

from .providers.base import Provider, ProviderError

EXPIRY_SECONDS = 15 * 60
MAX_WRONG_CODES = 3
PUBLIC_FIELDS = ("order_id", "elder", "address", "items", "quote", "total_minor", "requested_by",
                 "status", "provider_order_id", "error", "created_at", "placed_at")


class OrderError(Exception):
    """A rule stopped the order: limits, expiry, wrong code or wrong state."""


class OrderService:
    def __init__(self, provider: Provider, state_dir, *, currency="USD",
                 max_order_minor=5000, daily_cap_minor=10000, clock=time.time):
        self.provider = provider
        self.currency = currency
        self.max_order = max_order_minor
        self.daily_cap = daily_cap_minor
        self.clock = clock
        self.dir = Path(state_dir)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.orders_path = self.dir / "orders.json"
        self.audit_path = self.dir / "audit.jsonl"
        self.outbox_path = self.dir / "outbox.jsonl"

    # ---- helpers -------------------------------------------------------

    def money(self, minor: int) -> str:
        return f"{self.currency} {minor / 100:.2f}"

    def _load(self) -> dict:
        if not self.orders_path.exists():
            return {"orders": {}}
        return json.loads(self.orders_path.read_text())

    def _save(self, data: dict) -> None:
        tmp = self.orders_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2))
        tmp.replace(self.orders_path)

    def _append(self, path: Path, record: dict) -> None:
        with path.open("a") as f:
            f.write(json.dumps(record) + "\n")

    def _audit(self, event: str, **fields) -> None:
        # The audit trail never holds approval codes or payment details.
        self._append(self.audit_path, {"ts": self.clock(), "event": event, **fields})

    def _today(self) -> str:
        return time.strftime("%Y-%m-%d", time.localtime(self.clock()))

    @staticmethod
    def _hash(order_id: str, code: str) -> str:
        return hashlib.sha256(f"{order_id}:{code}".encode()).hexdigest()

    def _spent_today(self, data: dict) -> int:
        return sum(o["total_minor"] for o in data["orders"].values()
                   if o.get("status") == "placed" or o.get("placed_day") == self._today())

    def _public(self, order: dict) -> dict:
        out = {k: order.get(k) for k in PUBLIC_FIELDS}
        out["total"] = self.money(order["total_minor"])
        return out

    # ---- public operations ---------------------------------------------

    def draft(self, *, elder_name: str, address: str, items: list, requested_by: str = "") -> dict:
        if not address:
            raise OrderError(f"No delivery address is on file for {elder_name}.")
        quote = self.provider.quote(items, address)
        total = quote["total_minor"]
        if total > self.max_order:
            raise OrderError(f"This order is {self.money(total)}, above the "
                             f"{self.money(self.max_order)} limit for one order. A family member needs to place it.")
        data = self._load()
        if self._spent_today(data) + total > self.daily_cap:
            raise OrderError(f"This would go over today's {self.money(self.daily_cap)} grocery limit. "
                             "A family member needs to approve it.")

        order_id = "ORD-" + uuid.uuid4().hex[:8].upper()
        code = f"{secrets.randbelow(1_000_000):06d}"
        now = self.clock()
        data["orders"][order_id] = {
            "order_id": order_id, "elder": elder_name, "address": address, "items": items,
            "quote": quote, "total_minor": total, "requested_by": requested_by,
            "status": "awaiting_confirmation", "code_hash": self._hash(order_id, code),
            "wrong_codes": 0, "expires_at": now + EXPIRY_SECONDS, "created_at": now,
        }
        self._save(data)

        summary = ", ".join(f"{line['qty']} x {line['name']}" for line in quote["lines"])
        self._append(self.outbox_path, {
            "ts": now, "to": "primary caregiver",
            "text": (f"{requested_by or 'Someone'} asked for groceries for {elder_name}: {summary}. "
                     f"Total {self.money(total)}. Approval code {code} (valid 15 minutes). "
                     f"Share it only to approve order {order_id}."),
        })
        self._audit("draft", order_id=order_id, elder=elder_name, total_minor=total, requested_by=requested_by)
        return {
            "order_id": order_id,
            "status": "awaiting_confirmation",
            "total": self.money(total),
            "lines": quote["lines"],
            "delivery_to": address,
            "next_step": "A family member has been asked to approve. The order is placed only after they give "
                         "you the approval code. The code is not shown here.",
        }

    def confirm(self, order_id: str, code: str) -> dict:
        data = self._load()
        order = data["orders"].get(order_id)
        if not order:
            raise OrderError(f"There is no order {order_id}.")
        if order["status"] != "awaiting_confirmation":
            raise OrderError(f"{order_id} is {order['status']}, so it cannot be confirmed.")
        if self.clock() > order["expires_at"]:
            order["status"] = "expired"
            self._save(data)
            self._audit("expired", order_id=order_id)
            raise OrderError(f"{order_id} has expired. Draft a new order.")
        if not hmac.compare_digest(order["code_hash"], self._hash(order_id, str(code).strip())):
            order["wrong_codes"] += 1
            if order["wrong_codes"] > MAX_WRONG_CODES:
                order["status"] = "cancelled"
                order["error"] = "Cancelled after too many wrong approval codes."
            self._save(data)
            self._audit("wrong_code", order_id=order_id, wrong_codes=order["wrong_codes"])
            raise OrderError("That approval code is not right.")
        if self._spent_today(data) + order["total_minor"] > self.daily_cap:
            raise OrderError("Placing this would go over today's grocery limit.")

        try:
            provider_id = self.provider.place(order["quote"], order["address"])
        except ProviderError as exc:
            order["status"] = "failed"
            order["error"] = str(exc)
            self._save(data)
            self._audit("failed", order_id=order_id, reason=str(exc))
            raise OrderError(f"The store could not place the order: {exc}") from exc

        order.update(status="placed", provider_order_id=provider_id,
                     placed_day=self._today(), placed_at=self.clock())
        self._save(data)
        self._audit("placed", order_id=order_id, provider_order_id=provider_id,
                    total_minor=order["total_minor"])
        return self._public(order)

    def cancel(self, order_id: str) -> dict:
        data = self._load()
        order = data["orders"].get(order_id)
        if not order:
            raise OrderError(f"There is no order {order_id}.")
        if order["status"] != "awaiting_confirmation":
            raise OrderError(f"{order_id} is {order['status']}. Placed orders must be changed with the store directly.")
        order["status"] = "cancelled"
        self._save(data)
        self._audit("cancelled", order_id=order_id)
        return self._public(order)

    def status(self, order_id: str) -> dict:
        order = self._load()["orders"].get(order_id)
        if not order:
            raise OrderError(f"There is no order {order_id}.")
        return self._public(order)

    def list_orders(self) -> list:
        orders = sorted(self._load()["orders"].values(), key=lambda o: o["created_at"], reverse=True)
        return [self._public(o) for o in orders[:25]]

    def sweep_expired(self) -> int:
        """Expire every unconfirmed order whose approval window has passed.

        Reloads the order book each pass so it works on a fresh view even if
        another writer is active, and keeps going until nothing stale is left.
        Returns how many orders were expired.
        """
        swept = 0
        while True:
            data = self._load()
            now = self.clock()
            stale = [
                o for o in data["orders"].values()
                if o["status"] == "awaiting_confirmation" and now > o["expires_at"]
            ]
            if not stale:
                break
            for order in stale:
                order["status"] = "expired"
                self._audit("expired", order_id=order["order_id"])
                swept += 1
        return swept
