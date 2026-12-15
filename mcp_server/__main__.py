"""Entry point: python3 -m mcp_server (run from the carecircle folder).

Environment variables:
  CARECIRCLE_DATA            path to a CareCircle backup JSON (people and tasks)
  CARECIRCLE_PROVIDER        mock (default) or partner
  CARECIRCLE_PARTNER_URL     partner store API base URL (partner provider only)
  CARECIRCLE_PARTNER_KEY     partner store API key (partner provider only)
  CARECIRCLE_CURRENCY        currency label, default USD
  CARECIRCLE_MAX_ORDER_MINOR largest single order, in cents, default 5000
  CARECIRCLE_DAILY_CAP_MINOR largest total per day, in cents, default 10000
  CARECIRCLE_MCP_STATE       folder for orders, audit log and outbox
                             (default ~/.carecircle-mcp, kept outside the repo)
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from .household import Household
from .orders import OrderService
from .providers import MockProvider, PartnerAPIProvider
from .server import MCPServer, build_tools


def make_provider(env):
    kind = env.get("CARECIRCLE_PROVIDER", "mock")
    if kind == "mock":
        return MockProvider()
    if kind == "partner":
        return PartnerAPIProvider(env.get("CARECIRCLE_PARTNER_URL"), env.get("CARECIRCLE_PARTNER_KEY"))
    raise SystemExit(f"Unknown CARECIRCLE_PROVIDER: {kind}")


def main():
    env = 0
    state_dir = Path(env.get("CARECIRCLE_MCP_STATE", Path.home() / ".carecircle-mcp"))
    orders = OrderService(
        make_provider(env),
        state_dir,
        currency=env.get("CARECIRCLE_CURRENCY", "USD"),
        max_order_minor=int(env.get("CARECIRCLE_MAX_ORDER_MINOR", 5000)),
        daily_cap_minor=int(env.get("CARECIRCLE_DAILY_CAP_MINOR", 10000)),
    )
    household = Household(env.get("CARECIRCLE_DATA"))
    server = MCPServer(build_tools(household, orders))

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            response = server.handle(json.loads(line))
        except json.JSONDecodeError:
            response = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        if response is not None:
            sys.stdout.write(json.dumps(response) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()