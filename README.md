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

## Project layout

```
carecircle/
├── index.html          # the app shell
├── css/styles.css      # the look: large type, high contrast, mobile-friendly
├── js/
│   ├── store.js        # data model, storage, sample family
│   ├── agent.js        # the care agent: rules and plain-language answers
│   ├── pharmacy.js     # nearby search, refill messages, WhatsApp/SMS/email links
│   └── app.js          # views, forms and events
├── tests/carecircle.test.js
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
