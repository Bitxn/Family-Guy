"""Tests for the MCP layer. Run from the carecircle folder:

    python3 -m unittest discover -s tests -v
"""

import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from mcp_server.household import Household  # noqa: E402
from mcp_server.orders import OrderService  # noqa: E402
from mcp_server.providers import MockProvider  # noqa: E402
from mcp_server.server import MCPServer, build_tools  # noqa: E402

BACKUP = {
    "elders": [
        {"id": "e1", "name": "Margaret Ellis", "address": "12 Maple Street"},
        {"id": "e2", "name": "Robert Ellis", "address": "12 Maple Street"},
        {"id": "e3", "name": "Anna Lee", "address": ""},
    ],
    "needs": [
        {"id": "n1", "elderId": "e1", "title": "Low-sodium groceries", "category": "grocery", "done": False},
        {"id": "n2", "elderId": "e1", "title": "Podiatrist", "category": "appointment", "done": False},
        {"id": "n3", "elderId": "e2", "title": "Bread and milk", "category": "grocery", "done": True},
    ],
}


class FakeClock:
    def __init__(self, t=1_800_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


class Harness:
    """A server wired to a temp state folder, a mock store and a fake clock."""

    def __init__(self, max_order=5000, daily_cap=10000):
        self.dir = tempfile.TemporaryDirectory()
        self.clock = FakeClock()
        self.orders = OrderService(MockProvider(), self.dir.name, max_order_minor=max_order,
                                   daily_cap_minor=daily_cap, clock=self.clock)
        backup = Path(self.dir.name) / "backup.json"
        backup.write_text(json.dumps(BACKUP))
        self.household = Household(backup)
        self.server = MCPServer(build_tools(self.household, self.orders))

    def cleanup(self):
        self.dir.cleanup()

    def approval_code(self):
        """The code the family receives in the outbox (never shown to the requester)."""
        text = (Path(self.dir.name) / "outbox.jsonl").read_text().strip().splitlines()[-1]
        return re.search(r"Approval code (\d{6})", json.loads(text)["text"]).group(1)

    def call(self, name, **args):
        resp = self.server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                   "params": {"name": name, "arguments": args}})
        return resp["result"]

    def call_json(self, name, **args):
        result = self.call(name, **args)
        if result["isError"]:
            raise AssertionError(result["content"][0]["text"])
        return json.loads(result["content"][0]["text"])


class ProtocolTests(unittest.TestCase):
    def setUp(self):
        self.h = Harness()

    def tearDown(self):
        self.h.cleanup()

    def test_initialize_and_list_tools(self):
        init = self.h.server.handle({"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {}})
        self.assertEqual(init["result"]["serverInfo"]["name"], "carecircle")
        tools = self.h.server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]
        names = {t["name"] for t in tools}
        self.assertEqual(names, {"list_grocery_needs", "draft_grocery_order", "confirm_grocery_order",
                                 "cancel_order", "order_status", "list_orders"})

    def test_notifications_get_no_response(self):
        self.assertIsNone(self.h.server.handle({"jsonrpc": "2.0", "method": "notifications/initialized"}))

    def test_unknown_method_is_a_protocol_error(self):
        resp = self.h.server.handle({"jsonrpc": "2.0", "id": 2, "method": "nope"})
        self.assertEqual(resp["error"]["code"], -32601)

    def test_unknown_tool_is_a_tool_error(self):
        self.assertTrue(self.h.call("no_such_tool")["isError"])


class GroceryNeedsTests(unittest.TestCase):
    def setUp(self):
        self.h = Harness()

    def tearDown(self):
        self.h.cleanup()

    def test_lists_only_open_grocery_tasks(self):
        out = self.h.call_json("list_grocery_needs")
        self.assertEqual([n["task"] for n in out["open_grocery_needs"]], ["Low-sodium groceries"])

    def test_filters_by_first_name(self):
        out = self.h.call_json("list_grocery_needs", elder="Margaret")
        self.assertEqual(out["open_grocery_needs"][0]["elder"], "Margaret Ellis")


class OrderFlowTests(unittest.TestCase):
    def setUp(self):
        self.h = Harness()

    def tearDown(self):
        self.h.cleanup()

    def draft(self, items=None, elder="Margaret", requested_by="Margaret"):
        return self.h.call_json("draft_grocery_order", elder=elder, requested_by=requested_by,
                                items=items or [{"name": "milk", "qty": 2}, {"name": "eggs"}])

    def test_draft_is_not_placed_and_hides_the_code(self):
        draft = self.draft()
        self.assertEqual(draft["status"], "awaiting_confirmation")
        self.assertEqual(draft["delivery_to"], "12 Maple Street")
        code = self.h.approval_code()
        self.assertNotIn(code, json.dumps(draft))  # the person asking cannot read the code

    def test_correct_code_places_the_order(self):
        order = self.draft()
        placed = self.h.call_json("confirm_grocery_order", order_id=order["order_id"], code=self.h.approval_code())
        self.assertEqual(placed["status"], "placed")
        self.assertTrue(placed["provider_order_id"].startswith("MOCK-"))

    def test_an_order_cannot_be_placed_twice(self):
        order = self.draft()
        code = self.h.approval_code()
        self.h.call_json("confirm_grocery_order", order_id=order["order_id"], code=code)
        again = self.h.call("confirm_grocery_order", order_id=order["order_id"], code=code)
        self.assertTrue(again["isError"])

    def test_wrong_code_three_times_cancels_the_order(self):
        order = self.draft()
        for _ in range(2):
            self.assertTrue(self.h.call("confirm_grocery_order", order_id=order["order_id"], code="000000")["isError"])
        self.h.call("confirm_grocery_order", order_id=order["order_id"], code="000000")
        status = self.h.call_json("order_status", order_id=order["order_id"])
        self.assertEqual(status["status"], "cancelled")
        # Even the right code no longer works.
        self.assertTrue(self.h.call("confirm_grocery_order", order_id=order["order_id"],
                                    code=self.h.approval_code())["isError"])

    def test_approval_expires_after_fifteen_minutes(self):
        order = self.draft()
        self.h.clock.t += 16 * 60
        result = self.h.call("confirm_grocery_order", order_id=order["order_id"], code=self.h.approval_code())
        self.assertTrue(result["isError"])
        self.assertIn("expired", result["content"][0]["text"])

    def test_order_over_the_per_order_limit_is_refused(self):
        result = self.h.call("draft_grocery_order", elder="Margaret", items=[{"name": "rice", "qty": 5}])
        self.assertTrue(result["isError"])  # 5 x 12.00 + delivery is above 50.00
        self.assertIn("limit", result["content"][0]["text"])

    def test_daily_cap_counts_placed_orders(self):
        small = Harness(max_order=5000, daily_cap=1000)  # 10.00 a day
        try:
            first = small.call_json("draft_grocery_order", elder="Margaret", items=[{"name": "milk", "qty": 2}])
            small.call_json("confirm_grocery_order", order_id=first["order_id"], code=small.approval_code())
            blocked = small.call("draft_grocery_order", elder="Margaret", items=[{"name": "milk", "qty": 2}])
            self.assertTrue(blocked["isError"])
            self.assertIn("today", blocked["content"][0]["text"])
        finally:
            small.cleanup()

    def test_unknown_item_is_reported_clearly(self):
        result = self.h.call("draft_grocery_order", elder="Margaret", items=[{"name": "caviar"}])
        self.assertTrue(result["isError"])
        self.assertIn("caviar", result["content"][0]["text"])

    def test_person_without_address_cannot_be_ordered_for(self):
        result = self.h.call("draft_grocery_order", elder="Anna", items=[{"name": "milk"}])
        self.assertTrue(result["isError"])
        self.assertIn("address", result["content"][0]["text"])

    def test_unknown_person_is_refused(self):
        result = self.h.call("draft_grocery_order", elder="Nobody", items=[{"name": "milk"}])
        self.assertTrue(result["isError"])

    def test_bad_quantities_are_refused(self):
        for qty in (0, 99, "lots"):
            result = self.h.call("draft_grocery_order", elder="Margaret", items=[{"name": "milk", "qty": qty}])
            self.assertTrue(result["isError"], qty)

    def test_cancel_only_works_before_placing(self):
        order = self.draft()
        cancelled = self.h.call_json("cancel_order", order_id=order["order_id"])
        self.assertEqual(cancelled["status"], "cancelled")
        order2 = self.draft()
        self.h.call_json("confirm_grocery_order", order_id=order2["order_id"], code=self.h.approval_code())
        self.assertTrue(self.h.call("cancel_order", order_id=order2["order_id"])["isError"])

    def test_audit_log_never_contains_the_code(self):
        self.draft()
        code = self.h.approval_code()
        audit = (Path(self.h.dir.name) / "audit.jsonl").read_text()
        self.assertIn("draft", audit)
        self.assertNotIn(code, audit)


if __name__ == "__main__":
    unittest.main()
