# CareCircle MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) server that lets a voice
assistant or chat client help an older person ask for groceries. The family stays
in control.

```
"Can you order milk, eggs and bread?"          (said by Margaret)
        │
        ▼
  draft_grocery_order  ──►  order is DRAFTED, not placed
        │                    approval code ──► primary caregiver's outbox
        ▼
  family member reads the code, says it to the assistant
        │
        ▼
  confirm_grocery_order ──► placed with the store, once
```

## Why an approval step

Voice orders from older people can be misheard, repeated, or pressured by a
scammer on the phone. So nothing is placed until a family member approves it:

- The approval code goes to the **primary caregiver**, not to the person asking.
- The code expires after 15 minutes. Three wrong codes cancel the order.
- A per-order limit and a per-day limit are enforced at draft **and** at placement.
- Payment details never reach this code. The store takes payment at checkout.
- Every step is written to an audit log. Codes are never written to it.

## Tools

| Tool | What it does |
|---|---|
| `list_grocery_needs` | Open grocery tasks from CareCircle, optionally for one person |
| `draft_grocery_order` | Prices items and starts an order that waits for approval |
| `confirm_grocery_order` | Places a drafted order once the approval code matches |
| `cancel_order` | Cancels an order that has not been placed |
| `order_status` | Status of one order |
| `list_orders` | Recent orders |

## Store providers

The order flow talks to a `Provider` interface (`providers/base.py`):

| Provider | Status |
|---|---|
| `mock` (default) | A built-in catalogue with fake prices. It places no real orders. Use it for demos and tests. |
| `partner` | A seam for an **official** partner or enterprise ordering API. It refuses to run until you configure it, and its methods are not implemented yet. |

**Zepto and Pronto do not publish a public ordering API.** Checked December 2026:
Zepto's partner pages cover merchant and franchise onboarding, and the Pronto
search results pointed to an unrelated consumer app. This project does not scrape
store apps, reuse app login tokens, or automate checkout screens. Those break store
terms and put family payment details at risk. To connect a real store, get a signed
partner agreement with its API, then implement the three methods in
`providers/partner.py`.

## Run it

From the `carecircle` folder, with Python 3.9 or newer (standard library only, nothing to install):

```bash
python3 -m unittest discover -s tests -v          # tests
CARECIRCLE_DATA=backup.json python3 -m mcp_server  # server, speaks MCP over stdio
```

`backup.json` is the file from **Export backup** in the app. It holds the people and tasks.

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `CARECIRCLE_DATA` | none | Path to the CareCircle backup JSON |
| `CARECIRCLE_PROVIDER` | `mock` | `mock` or `partner` |
| `CARECIRCLE_CURRENCY` | `USD` | Label for amounts |
| `CARECIRCLE_MAX_ORDER_MINOR` | `5000` | Largest single order, in minor units (cents) |
| `CARECIRCLE_DAILY_CAP_MINOR` | `10000` | Largest total placed per day |
| `CARECIRCLE_MCP_STATE` | `~/.carecircle-mcp` | Orders, audit log and outbox. Kept outside the repo. |

### Connect a client

See [`client-config.example.json`](client-config.example.json). Replace the paths with
your own. Most MCP clients read a config of this shape.

### Wire the outbox to the family

`outbox.jsonl` in the state folder holds approval messages. Connect it to the
caregiver's phone with whatever you trust: a WhatsApp or SMS bridge, a push service, or
a simple watcher that forwards new lines. This project does not send messages itself.
