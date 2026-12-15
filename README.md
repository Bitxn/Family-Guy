# CareCircle 🫶

**A family caretaker agent for the people we love.**

CareCircle keeps watch over the older relatives in your family: their medicines,
their daily check-ins, their appointments and errands. When something needs
attention, it tells the right person, and it can draft a refill request to a
nearby pharmacy in one tap.

Built with plain HTML, CSS and JavaScript. No framework, no build step, no
account, no server. Open `index.html` and it runs.

---

## What it does

| | |
|---|---|
| 🌤 **Today** | A daily briefing from the agent: what is urgent, what is due, and what can wait. Medicine checklist with *Given* / *Skip* buttons. |
| 🧓 **Elders** | A profile per person: conditions, allergies, doctor, emergency contact, medicines with stock, tasks, and daily check-ins with mood. |
| 💊 **Pharmacies** | Find pharmacies near you (OpenStreetMap data, no API key), save the good ones, and call or message them. |
| 🫶 **Care circle** | The family and helpers who can act: primary caregiver, backup, helpers, viewers. One-tap call, WhatsApp, or email. |
| ✨ **Ask the agent** | Plain questions, plain answers: *"Who needs a refill?"*, *"Anything missed today?"*, *"How is Margaret doing?"* |

### The care agent

The agent is a set of clear, readable rules. It runs entirely in your browser.

| Watches for | Level | What it does |
|---|---|---|
| Medicine supply under 7 days | 🟠 warn | Suggests a refill and offers *Order refill* |
| Supply under 2 days | 🔴 urgent | Same, flagged first |
| A dose not confirmed an hour after its time | 🔴 urgent | Asks someone to check and mark it Given or Skipped |
| A dose coming up within the hour | 🔵 info | Reminds you to mark it once given |
| No check-in by 11:00 | 🔵 info | Nudges a call or visit |
| Three low-mood check-ins in a row | 🟠 warn | Offers the emergency contact's phone |
| Tasks overdue, or due within two days | 🟠 / 🔵 | Lists them, with *Mark done* |

The thresholds are constants at the top of [`js/agent.js`](js/agent.js). Change them to suit your family.

### Emergency SOS

A red **SOS** button sits on every screen, and **🆘 SOS** is on each person's page.
One tap opens an emergency panel with:

- **Call 911** (or the number set under Settings, e.g. 112 or 999), and a call to the person's emergency contact.
- **Text and WhatsApp** to every family member, with a ready message: the person's name, address, last known location as a map link, conditions, allergies, medicines, and doctor.
- **Print medical card** for paramedics, with the same details on one page.

A web page cannot dial or send by itself. The panel opens your phone's own call and
message apps, and a person presses send. That keeps the family in control of every message.

### Refill requests, without the surprises

When you tap **Order refill**, CareCircle writes the message: patient, medicine,
quantity, prescriber, allergies, and where to deliver. You can edit it, then
open **WhatsApp**, **text message** or **email** with the message ready. Your own
app sends it. Nothing is sent automatically, and nothing leaves the device until
you press send.

---

## Quick start

```bash
git clone https://github.com/<your-username>/carecircle.git
cd carecircle
open index.html        # macOS; or just double-click the file
```

Prefer a local server (needed for the "Use my location" button in some browsers)?

```bash
npx serve .            # or: python3 -m http.server 8080
```

Then click **Load sample family** to see the agent working with example data.

### Run the tests

```bash
node --test tests/
```

Requires Node 18 or newer. The tests cover the agent rules and the pharmacy helpers.

---

## Privacy

- All data is stored in your browser's `localStorage`. There is no server and no account.
- **Export backup** saves a JSON file you control. **Import backup** restores it.
- Pharmacy search sends only the area you type (or your location, if you allow it) to OpenStreetMap's public services.
- Keep backups somewhere safe. They contain health information.

## Important

CareCircle organises information. It does **not** give medical advice, and it is
not a replacement for a doctor, a pharmacist, or emergency services. In an
emergency, call your local emergency number first.

---

## Voice ordering layer (MCP)

[`mcp_server/`](mcp_server/README.md) is an MCP server. A voice assistant can take a
grocery request from an older person, but **nothing is placed until a family member
approves it** with a code sent to their own phone. It also enforces per-order and
per-day spending limits and keeps an audit log. It is standard-library Python, with
nothing to install.

The store integration is a `mock` provider for demos. Zepto and Pronto do not publish
a public ordering API, so there is no live store connection. See the MCP README for
how a real partner integration plugs in.

```bash
python3 -m unittest discover -s tests -v
```

## Project layout

```
carecircle/
├── index.html          # the app shell
├── css/styles.css      # the look: large type, high contrast, mobile-friendly
├── js/
│   ├── store.js        # data model, storage, sample family
│   ├── agent.js        # the care agent: rules and plain-language answers
│   ├── pharmacy.js     # nearby search, refill messages, WhatsApp/SMS/email links
│   ├── sos.js          # emergency message and map link
│   └── app.js          # views, forms, SOS panel and events
├── mcp_server/         # MCP layer: approval-gated grocery orders (Python, stdlib only)
│   ├── server.py       # MCP over stdio and the tool definitions
│   ├── orders.py       # draft, approval code, limits, audit log
│   ├── household.py    # reads people and tasks from a backup
│   ├── providers/      # store interface, mock store, partner seam
│   └── README.md
├── tests/
│   ├── carecircle.test.js   # agent and pharmacy tests (node --test tests/)
│   ├── sos.test.js          # SOS message tests (node --test tests/)
│   └── test_mcp_server.py   # MCP and order tests (python3 -m unittest discover -s tests)
├── LAUNCH_THREAD.md    # the launch post, ready for X / Twitter
└── README.md
```

## Ideas on the roadmap

- Multiple households and shared care across cities
- Push or SMS reminders for missed doses (via a small server or a service of your choice)
- Import prescriptions from a photo
- Pharmacy stock checks where a pharmacy offers an API
- A proper PWA install for phones

Contributions welcome. Open an issue first for larger changes.

## License

MIT. See [LICENSE](LICENSE).
