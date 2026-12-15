"""CareCircle MCP server: a small, dependency-free MCP over stdio (JSON-RPC 2.0).

Tools let a voice assistant or chat client help an older person ask for groceries.
Each order needs a family member's approval code before it is placed. See README.md.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Callable

from .household import Household
from .orders import OrderError, OrderService
from .providers.base import ProviderError

PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "carecircle", "version": "1.0.0"}
MAX_ITEMS = 20
MAX_QTY = 20


@dataclass
class Tool:
    name: str
    description: str
    schema: dict
    fn: Callable[[dict], dict]

    def describe(self) -> dict:
        return {"name": self.name, "description": self.description, "inputSchema": self.schema}


def parse_items(raw) -> list:
    if not isinstance(raw, list) or not raw:
        raise ValueError("Give at least one item, for example [{\"name\": \"milk\", \"qty\": 2}].")
    if len(raw) > MAX_ITEMS:
        raise ValueError(f"Keep an order to {MAX_ITEMS} different items. Split it into two orders.")
    items = []
    for entry in raw:
        name = str(entry.get("name", "")).strip()
        try:
            qty = int(entry.get("qty", 1))
        except (TypeError, ValueError):
            raise ValueError(f"The quantity for '{name}' must be a whole number.")
        if not name:
            raise ValueError("Every item needs a name.")
        if not 1 <= qty <= MAX_QTY:
            raise ValueError(f"The quantity for '{name}' must be between 1 and {MAX_QTY}.")
        items.append({"name": name, "qty": qty})
    return items


def build_tools(household: Household, orders: OrderService) -> list:
    def list_grocery_needs(args):
        elder = household.find_elder(args["elder"]) if args.get("elder") else None
        needs = household.open_grocery_needs(elder["id"] if elder else None)
        return {"open_grocery_needs": [
            {"elder": household.elder_name(n["elderId"]), "task": n["title"], "due": n.get("due") or None}
            for n in needs]}

    def draft_grocery_order(args):
        elder = household.find_elder(args.get("elder", ""))
        items = parse_items(args.get("items"))
        draft = orders.draft(elder_name=elder["name"], address=elder.get("address", ""),
                             items=items, requested_by=str(args.get("requested_by", "")).strip())
        return draft

    def confirm_grocery_order(args):
        return orders.confirm(str(args.get("order_id", "")).strip(), str(args.get("code", "")))

    def cancel_order(args):
        return orders.cancel(str(args.get("order_id", "")).strip())

    def order_status(args):
        return orders.status(str(args.get("order_id", "")).strip())

    def list_orders(args):
        return {"orders": orders.list_orders()}

    person = {"type": "string", "description": "Name or first name of the person, e.g. 'Margaret'."}
    order_id = {"type": "string", "description": "The order id, e.g. ORD-1A2B3C4D."}
    return [
        Tool("list_grocery_needs",
             "List open grocery tasks from CareCircle, optionally for one person.",
             {"type": "object", "properties": {"elder": person}},
             list_grocery_needs),
        Tool("draft_grocery_order",
             "Start a grocery order for a person. It is NOT placed yet: a family member must approve it "
             "with a code sent to their own phone. Tell the requester that the family has been asked.",
             {"type": "object", "required": ["elder", "items"], "properties": {
                 "elder": person,
                 "items": {"type": "array", "maxItems": MAX_ITEMS, "items": {
                     "type": "object", "required": ["name"], "properties": {
                         "name": {"type": "string"},
                         "qty": {"type": "integer", "minimum": 1, "maximum": MAX_QTY, "default": 1}}}},
                 "requested_by": {"type": "string", "description": "Who asked for it, e.g. 'Margaret'."}}},
             draft_grocery_order),
        Tool("confirm_grocery_order",
             "Place a drafted order. Only use this when a family member has given the approval code.",
             {"type": "object", "required": ["order_id", "code"], "properties": {
                 "order_id": order_id,
                 "code": {"type": "string", "description": "The six-digit approval code from the family."}}},
             confirm_grocery_order),
        Tool("cancel_order", "Cancel an order that has not been placed yet.",
             {"type": "object", "required": ["order_id"], "properties": {"order_id": order_id}},
             cancel_order),
        Tool("order_status", "Check the status of an order.",
             {"type": "object", "required": ["order_id"], "properties": {"order_id": order_id}},
             order_status),
        Tool("list_orders", "List recent grocery orders and their status.",
             {"type": "object", "properties": {}},
             list_orders),
    ]


class MCPServer:
    def __init__(self, tools: list):
        self.tools = {t.name: t for t in tools}

    def handle(self, req: dict):
        """Return a JSON-RPC response dict, or None for notifications."""
        rid = req.get("id")
        method = req.get("method", "")
        params = req.get("params") or {}
        if rid is None:
            return None  # notifications such as notifications/initialized
        try:
            if method == "initialize":
                result = {"protocolVersion": params.get("protocolVersion", PROTOCOL_VERSION),
                          "capabilities": {"tools": {}}, "serverInfo": SERVER_INFO}
            elif method == "ping":
                result = {}
            elif method == "tools/list":
                result = {"tools": [t.describe() for t in self.tools.values()]}
            elif method == "tools/call":
                result = self.call(params.get("name", ""), params.get("arguments") or {})
            else:
                return {"jsonrpc": "2.0", "id": rid,
                        "error": {"code": -32601, "message": f"Unknown method: {method}"}}
        except Exception as exc:  # keep the server alive on unexpected errors
            return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32603, "message": str(exc)}}
        return {"jsonrpc": "2.0", "id": rid, "result": result}

    def call(self, name: str, args: dict) -> dict:
        tool = self.tools.get(name)
        if not tool:
            return _text(f"Unknown tool: {name}", error=True)
        try:
            return _text(json.dumps(tool.fn(args), indent=2))
        except (OrderError, ProviderError, LookupError, ValueError, KeyError) as exc:
            # Business rules come back as tool errors the assistant can read aloud.
            return _text(str(exc) or "Something went wrong.", error=True)


def _text(text: str, error: bool = False) -> dict:
    return {"content": [{"type": "text", "text": text}], "isError": error}
