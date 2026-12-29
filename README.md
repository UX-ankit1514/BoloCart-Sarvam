# BoloCart — Speak. Bill. Manage.

**Voice-first billing and inventory for Indian kirana stores.** Say the customer's order the way you would say it across the counter. BoloCart turns it into a bill, asks only about what was unclear, and updates the stock once the owner approves. It runs on ordinary phones, with no billing hardware.

| Helper says | BoloCart does |
| --- | --- |
| “आधा किलो loose चावल … और दो packet Maggi” | Adds the rice. Asks which Maggi: 35 g for ₹10 or 70 g for ₹20. |
| “बीस रुपये वाली” | Picks the 70 g packet. Total ₹140. |
| “Sorry, make the Maggi just one packet” | Changes that line `2 → 1`. Total **₹120**, with Undo beside it. |

**Sarvam Year-End Hackathon · Open Initiative.** BoloCart began at the Wispr × Scaler Hackathon in November 2026. The direct Sarvam voice described here was built from 25 December. [What is new and what is not](#before-and-during-this-hackathon) · [Known limitations](docs/limitations.md)

```bash
git clone https://github.com/UX-ankit1514/BoloCart-Sarvam.git && cd BoloCart-Sarvam
npm ci                     # Node 22 and Java 21
npm run emulators          # terminal 1: local sign-in and database (first run downloads them)
npm run demo               # terminal 2: demo shop with the free demo voice, no key needed
# open http://localhost:3000 and tap “Use Owner · Ramesh” or “Use Helper · Rahul”
```

**No microphone or key?** Tap **Use Helper · Rahul**, then **Try a practice order**: pick a Maggi pack, change two packets to one, and undo it. It takes about 30 seconds and saves nothing. [How it works](#practice-order-no-microphone-no-key)

This build is not hosted yet. To hear Sarvam in it you need your own key: [run it with Sarvam voice](#run-the-demo-without-docker).

---

## Contents

[Problem](#problem) · [Users](#who-it-is-for) · [Ways to work](#two-ways-to-work) · [Sarvam](#how-it-uses-sarvam) · [Languages](#languages) · [Before and during](#before-and-during-this-hackathon) · [Screenshots](#screenshots) · [Features](#core-features) · [Quick start](#quick-start-docker) · [Demo mode](#demo-mode-what-is-real) · [Architecture](#technical-architecture) · [Tech stack](#technology-stack) · [Live mode](#live-mode-configuration) · [Environment variables](#environment-variables) · [Firebase setup](#firebase-setup) · [Voice setup](#voice-setup-sarvam) · [Testing](#testing) · [API](#api-summary) · [Security](#security-considerations) · [Limitations](#known-limitations) · [Submission links](#submission-links)

## Problem

In a busy kirana store, a helper collects the customer's items and then **repeats the list aloud** to the owner. The owner remembers prices, does the arithmetic, and writes or calculates the bill. Inventory is updated separately, or not at all. This means repeated communication, mental math, billing mistakes and stock records nobody trusts.

> How might we help kirana owners and helpers turn everyday verbal orders into accurate digital bills and synchronized inventory, without new hardware or complicated software?

Voice comes first because the workflow is already verbal. BoloCart turns the helper's spoken list into a structured cart instead of making them learn data entry. Voice-first does not mean voice-only: every step also works by touch.

## Who it is for

| Person | What they do in BoloCart |
| --- | --- |
| **Store owner** (e.g. Ramesh) | Creates the store, invites helpers, maintains the catalog and stock, reviews incoming orders, approves price changes, finalizes bills, shares receipts, sees today's sales. |
| **Store helper** (e.g. Rahul) | Joins with an invitation code, speaks or types the customer's order, fixes items, and taps **Send to owner**. Sees live status of their orders. Never sees revenue or stock. |
| **Owner working alone** | Uses **New voice bill** to create, review and finalize an order without any helper. |
| **Customer** | Needs no app or account. Can receive the receipt on WhatsApp or as a print/PDF. |

## Two ways to work

**Quiet hours, one shopkeeper.** Tap **New voice bill**, speak the order, fix anything unclear, choose the payment and tap **Finalize bill**. The receipt is saved and the stock goes down once.

**Rush hour, helper and owner.** The helper speaks the order while collecting the goods and taps **Send to owner**. It appears in the owner's queue with the helper's name. The owner checks prices and stock, returns it with a note if something is wrong, or finalizes it. Only the owner can approve a price or finalize a bill.

**When a delivery arrives,** the owner speaks it the same way under **Receive stock**. Nothing is added to the shelf until **Confirm stock**.

## How it uses Sarvam

Three products, called directly from the Next.js server. There is no agent platform in between, and the key never reaches the phone.

| Product | Job in BoloCart | Code |
| --- | --- | --- |
| **Saaras** (`saaras:v4`) | Hears the order, mixed languages included, and detects the language | [transcribe.ts](lib/server/sarvam/transcribe.ts) |
| **Sarvam 105B** (`sarvam-105b-conversations`) | Works out what to add, change or remove, as strict JSON | [interpret.ts](lib/server/sarvam/interpret.ts) |
| **Bulbul** (`bulbul:v4-flash`) | Asks the question and reads back the change and the new total | [speak.ts](lib/server/sarvam/speak.ts) |

105B only *proposes*. BoloCart checks each edit against what was said, takes prices from the shop's own catalog, and asks when it is not sure. Voice cannot send an order, approve a price or finalize a bill. Full pipeline: [docs/voice-agent.md](docs/voice-agent.md).

## Languages

English, Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil and Telugu, plus Hinglish. You can switch between turns.

| Checked on 25 December 2026 | Result |
| --- | --- |
| Four-turn cart task in each of the 11 languages and Hinglish, live Sarvam APIs, **synthetic speech** | 48 of 48 turns correct |
| Real speakers, accents, shop noise, real phones | Not tested yet |
| Replies outside English read by a native speaker | Not done yet |

Voice, questions and replies follow the speaker's language. Menus and buttons are in English. Method and results per language: [docs/voice-agent.md](docs/voice-agent.md#5-languages).

## Before and during this hackathon

| November 2026 (commit [`5d81989`](https://github.com/UX-ankit1514/BoloCart-Sarvam/tree/5d81989)) | From 25 December 2026 |
| --- | --- |
| Sign-in, roles, invitations, catalog, pricing, helper-to-owner orders, one-time finalization, stock ledger, receipts, offline drafts | Bolna removed. Saaras, Sarvam 105B and Bulbul called directly |
| Voice through a Bolna web call, with Gemini doing the understanding | Checks that compare every proposed edit with what was said |
| Hindi, English and Hinglish | 11 languages plus Hinglish, with spoken and written replies |
| Mic card that filled half the phone | Compact voice bar, questions answered in their own row, redesigned owner home and stock receiving |
| No way to test the mic without placing an order | Microphone check in the voice settings (26 December) |
| Owner scrolled the whole queue to find an order | Search waiting orders by helper or order number (27 December) |
| Trying a correction meant speaking or typing into a real draft | Practice order in the no-key demo (28 December) |

The full Git history is in this repository. Details and the demo script: [docs/hackathon.md](docs/hackathon.md).

## Screenshots

Mobile screens at 390 × 844 with synthetic data, taken by `tests/e2e/screens.spec.ts` (the queue search and the practice order separately, also with synthetic data). Voice answers in these images come from the scripted test fixture; see the [language test notes](docs/voice-agent.md#5-languages) for the separate synthetic tests against live Sarvam APIs.

| Helper: new order | Helper: clarification | Owner: home | Owner: bill review |
| --- | --- | --- | --- |
| ![Empty new order with a Speak button](docs/screenshots/02-helper-new-order.png) | ![The app asks which Maggi pack was meant](docs/screenshots/03-helper-clarification.png) | ![Owner home with the incoming order](docs/screenshots/05-owner-home.png) | ![Owner reviewing the bill](docs/screenshots/06-owner-review.png) |
| **Order sent** | **Receive stock by voice** | **Inventory** | **Product** |
| ![Order sent to the owner](docs/screenshots/04-helper-sent.png) | ![Sugar and atta received by voice, waiting for the owner to confirm](docs/screenshots/10-receive-stock.png) | ![Inventory list](docs/screenshots/08-inventory.png) | ![Product with stock history](docs/screenshots/09-product.png) |
| **Owner: find an order in a rush** | **Microphone check** | **Practice order (no-key demo)** | |
| ![Two of six waiting orders shown after searching for amit](docs/screenshots/15-queue-search.png) | ![Voice settings with a clear microphone result](docs/screenshots/14-mic-check.png) | ![Practice order after the correction: Maggi 2 to 1, total 140 to 120 rupees, Undo beside it](docs/screenshots/16-practice-order.png) | |

The layout of owner home and team follows the product owner's wireframes. The visual language is the light “Open Air” design system in [DESIGN.md](DESIGN.md).

## Core features

| Area | What works today |
| --- | --- |
| **Voice ordering** | Tap Speak, say the whole list with pauses, tap Stop. The list appears with one question for anything unclear, answerable by voice or tap. With Sarvam voice this works in 11 languages and can change language between turns. Without a key, the free demo voice uses the browser's speech recognition and a rule-based parser (no AI). Typing always works, also offline. |
| **Microphone check** | Optional **Test mic** in the voice settings. Shows the live sound level, says whether it is silent, faint or clear, and explains how to allow a blocked microphone. Runs on the phone: nothing is sent or saved, and it uses no voice credits. |
| **Practice order** | In the no-key demo only: a guided order for trying the pack question, a correction and Undo without a microphone. Same parser and cart engine as a real order, kept in memory. It cannot be sent or billed. |
| **Corrections** | “Sorry, make it one packet” changes that line, marks it `2 → 1`, shows the old and new total and offers Undo. |
| **Understanding Hinglish** | Products, aliases (`aata`/`atta`/`आटा`), quantities (`aadha kilo`, `ek paav`, `dedh`, `do sau`), units, pack sizes (`70 gram wali Maggi`), spoken prices (`220 rupaye kilo`), corrections (`Nahi, do Maggi nahi, ek Maggi`, `Atta aadha kilo kar do`), removal (`chawal hata do`), `ek aur Kurkure`, undo and `total kitna hua`. Everything resolves only against the store catalog, so the app never invents a product. |
| **Clarification** | Ambiguous items (Maggi 35 g vs 70 g, Kurkure ₹10/₹20, Pepsi 500/750 ml, dal variants) stay in the draft with tap-to-choose chips. You can also say `20 rupaye wala`. Unknown items are kept for review and block billing. |
| **Safety checks** | Unusual quantities such as `Dal 200 kg` are kept exactly as spoken and flagged for confirmation. Pack size is kept separate from count: “two 500 ml bottles” is 2 × the 500 ml SKU. |
| **Helper → owner sync** | Each customer gets their own order ID and number. **Send to owner** is idempotent (a stable submission ID). The owner's queue updates in real time through Firestore listeners, with no refresh needed (measured at 4–8 ms after the acknowledged send in local E2E runs). |
| **Finding an order in a rush** | With two or more orders waiting, the owner can search them by helper name (any part, any case, Hindi or English letters) or by number. `41`, `0041` and `#0041` find order #0041 and never #0141 or #0410. Oldest stays first, the screen shows “2 of 6 pending”, new arrivals are still announced when the search hides them, and one tap shows everything again. It filters the list already on the phone, so it reads nothing extra. Same on Home and **Orders → Pending**, owner only. |
| **Owner review** | Server-computed quote: catalog price, stale-price detection, stock availability and shortage, approve or reject helper price proposals, set a bill-only rate, edit or add items, discount, payment method and status (recorded only), and return to the helper with a note or cancel. **Finalize bill** stays disabled until every blocking issue is resolved. |
| **Finalization** | One Firestore transaction re-checks membership, state, revision, price versions, approvals and stock, then writes the invoice snapshot, stock decrements, ledger movements, order status, idempotency record and audit entry. A double tap or retry returns the same bill, and stock is deducted once. |
| **Receipts** | Immutable snapshot with a sequential number (`BC-000123`). Print or save as PDF, WhatsApp click-to-chat (the phone number is optional, confirmed first and never stored), copy text, and native share. You can reopen any bill and share it again. |
| **Inventory** | Catalog CRUD with aliases, variants, pack sizes and per-product tax mode. Opening stock is recorded as a ledger movement. Voice or manual **receive stock** with owner confirmation (idempotent). Adjustments for damage, wastage, missing stock, returns and corrections can never go negative. Low-stock and out-of-stock indicators, plus a per-product movement history. |
| **Bills** | History by date with search, a daily sales total, and **void** with a reversal record that restocks only the goods actually returned. |
| **Team** | 6-character single-use invitation codes that expire after 24 h, can be revoked, and are hash-stored and rate-limited. Atomic join. **Remove access** takes effect on the next request: listeners stop, local data is cleared, and active voice sessions are revoked. |
| **Offline** | Drafts persist in IndexedDB per user and store. Offline edits apply locally with the same engine and catalog cache, then sync on reconnect with stable action IDs. A pending send keeps its original submission ID and retries automatically. *Saved on this device*, *Waiting to sync* and *Sent* are shown as separate states. |

## Quick start (Docker)

**Requirements:** Docker with Compose v2.24 or newer. No Node.js, Java or Firebase account is needed.

> Docker was last run on 29 November 2026, before the voice changes. This build was tested with the [npm steps](#run-the-demo-without-docker), so use those if you want the checked path.

```bash
docker compose up            # first build takes a few minutes; later starts take about 30 s
```

| Service | URL | Notes |
| --- | --- | --- |
| BoloCart app | http://localhost:3000 | `/api/health` reports `status: ok` once the demo seed is ready |
| Firestore emulator | `localhost:8080` | The browser connects directly, so the port must be reachable |
| Auth emulator | `localhost:9099` | Same as above |
| Emulator UI | http://localhost:4000 | Inspect the demo data |

If a port is already taken, override it without a `.env` file, for example `APP_PORT=3200 docker compose up`. The variables `AUTH_EMULATOR_PUBLIC_PORT`, `FIRESTORE_EMULATOR_PUBLIC_PORT` and `EMULATOR_UI_PORT` work the same way. Demo data persists in the `emulator-data` volume across restarts, and the seed never duplicates records. To reset everything, run `docker compose down -v`.

### Run the demo without Docker

Needs Node 22 and Java 21.

```bash
npm ci
npm run emulators       # terminal 1: local Auth and Firestore
npm run demo            # terminal 2: http://localhost:3000, free demo voice, no key
npm run demo -- --voice sarvam --key-file /path/to/.env    # real Sarvam voice, uses your credits
```

> **Use `npm run demo`, not `npm run dev`, if your folder has a filled `.env`.** Next.js loads `.env` by itself, so `npm run dev` would connect to the live project named there. `npm run demo` forces the local emulators and blanks every live credential first. `--key-file` reads only the `SARVAM_API_KEY` line and never prints it.

### Demo accounts (synthetic, emulator only)

Password for all of them: **`demo1234`**. The login screen has one-tap buttons for each account.

| Account | Role | Use it to |
| --- | --- | --- |
| `owner@bolocart.demo` | Owner (Ramesh) | Review and finalize bills, inventory, team, settings |
| `helper1@bolocart.demo` | Helper (Rahul) | Create and send orders |
| `helper2@bolocart.demo` | Helper (Amit) | Second helper, for simultaneous orders |
| `newhelper@bolocart.demo` | Not a member yet (Priya) | Try **Join with an invitation code** using **`KRN842`** (single use, valid 30 days) |

The demo store is “Sharma Kirana Store”. It has 29 synthetic products with illustrative prices (e.g. rice ₹200/kg, toor dal ₹100/kg). Several products are deliberately ambiguous (Maggi 35 g/70 g, Kurkure, Lay's, Pepsi, milk), and three products start below their low-stock threshold.

### Practice order (no microphone, no key)

The quickest way to see the clarification, correction and Undo. It uses no microphone, Sarvam key or credits.

1. Start the demo with `npm run demo` (no `--voice`) and tap **Use Helper · Rahul**. As the owner, open **New voice bill** instead.
2. Tap **Try a practice order**, then the sentence *“aadha kilo chawal aur do packet Maggi”* (half a kilo of loose rice and two packets of Maggi).
3. BoloCart asks which Maggi. Tap **70 g ₹20**: rice ₹100 + 2 × ₹20 = **₹140**.
4. Tap *“Maggi ek kar do”* (make it one Maggi). The same line changes `2 → 1` and the total falls to **₹120**. Tap **Undo** to get two packets and ₹140 back.
5. **Restart** and choose **35 g ₹10** (₹120, then ₹110), or **Exit**.

The sentences go through the same rule-based parser and cart engine as typed orders, on the synthetic demo catalog. The practice cart lives only on that screen: it is not saved, sent, billed or counted, and leaving or reloading clears it. A draft you had open is still there when you come back.

It is offered only when the server runs on the local emulators with the free demo voice. With Sarvam voice, scripted test voice or live Firebase the button is absent and the address shows “page not found”.

### Two-phone walkthrough (about 3 minutes)

1. Open the app in two browsers or profiles, or on two phones on the same Wi-Fi via `http://<your-computer-LAN-IP>:3000`. Sign in as **Helper · Rahul** in one and **Owner · Ramesh** in the other.
2. **Helper:** tap the mic and say *“Aadha kilo chawal, aadha kilo dal, ek Diet Coke aur do packet Maggi”*, or tap **Type** and paste it. Maggi asks *Which one?*, so tap **70 g** or say *“20 rupaye wala”*. Then try *“Maggi ek kar do”* or *“chawal hata do”*.
3. **Helper:** tap **Send to owner**. The owner's phone shows the order instantly.
4. **Owner:** tap **Review bill**, change a quantity, and approve a price if the helper said *“… 220 rupaye kilo”*. Pick Cash/UPI, then tap **Finalize bill**. The receipt appears with **WhatsApp** and **Print / PDF**.
5. **Owner → Inventory:** rice dropped by exactly 500 g, and the movement history shows the sale. Try **Receive stock** with *“50 kilo cheeni, 20 kilo aata aur 30 packet Kurkure aaye hain”*, choose the Kurkure pack, then **Confirm stock**.
6. **Owner → Team:** generate a code, sign in as `newhelper@…` elsewhere and join, then **Remove access** and watch that session lose access immediately.

> The browser microphone needs a **secure context**. It works on `http://localhost` and on HTTPS. Phones opening the plain-HTTP LAN URL get everything except the mic; they can use the typed-command box. For mic on a phone, put the app behind HTTPS (a deploy or a tunnel such as `cloudflared tunnel --url http://localhost:3000`).

## Demo mode: what is real

| Real in demo mode | Simulated or substituted (and labeled in the UI) |
| --- | --- |
| Email/password sign-in (Auth emulator), roles and server-side authorization | Firebase runs as **local emulators** (`demo-bolocart`), not a cloud project |
| Real-time owner–helper sync, offline queue and idempotent send | Data is **synthetic** (store, people, catalog, prices) |
| Server-side billing math, the atomic finalize transaction, stock deduction, ledger, low stock and void/restock | **Voice** depends on how the server was started, and the screen always says which: *Demo voice* (browser recognition + **rule-based parser, no AI**), *Voice by Sarvam* (live), or *Test fixture* (scripted answers for tests). |
| Receipts, print/PDF and WhatsApp click-to-chat links | **Payments are only recorded** (no money moves). Receipts are retail receipts, **not GST invoices**. WhatsApp opens a prefilled chat; nothing is sent automatically. |

A **Demo mode** chip on every screen opens this same explanation. Live mode never falls back to demo mode silently: with invalid configuration, `/api/health` returns 503 and the app shows a configuration error.

## Technical architecture

```mermaid
flowchart LR
  subgraph Phones["Owner & helper phones (one mobile-first web app)"]
    UI["Next.js React UI<br/>IndexedDB drafts · Firestore listeners"]
  end
  UI -- "ID token · JSON API" --> API["Next.js route handlers<br/>auth · zod · rate limits"]
  API --> DOM["Pure domain engine<br/>parser · catalog match · units · pricing · state machine"]
  API -- "Admin SDK transactions" --> FS[("Cloud Firestore<br/>or emulator")]
  UI -- "read-only listeners (security rules)" --> FS
  UI -- "sign-in" --> AUTH["Firebase Auth<br/>or emulator"]
  API -- "verify ID token" --> AUTH
  API -- "recorded turn" --> STT["Sarvam Saaras v4<br/>speech to text"]
  API -- "transcript + product names" --> LLM["Sarvam 105B<br/>proposed edits"]
  API -- "validated reply" --> TTS["Sarvam Bulbul v4<br/>speech"]
```

- **All writes go through the server.** Firestore security rules deny every client write. The browser only reads what the rules allow: owners read their store, and helpers read only their own orders. Every API request verifies the Firebase ID token and re-reads the **current** membership, so revocation is immediate.
- **One engine for every input.** Taps, typed commands, demo voice and Sarvam voice all produce the same `OrderAction` schema. That schema passes zod validation and then the pure engine in `lib/domain` (catalog matching, unit normalization, pricing, overrides, undo). AI output is treated as an untrusted proposal: voice can edit the current draft, but it can never send, approve prices or finalize.
- **Money and quantity** are integers: paise, grams, millilitres and sellable units. The line amount is `round_half_up(qty × rate / unitsPerSellUnit)` computed with BigInt.
- **Finalization** is a single transaction with idempotency keys. Invoices are immutable snapshots, and later price changes never alter past bills.

The full design is in [ARCHITECTURE.md](ARCHITECTURE.md), and the voice integration in [docs/voice-agent.md](docs/voice-agent.md).

```text
app/                 pages (owner/*, helper/*, login, register, onboarding, join) + app/api/** route handlers
components/          UI primitives (DESIGN.md tokens), shell/dock, billing, voice, owner widgets
lib/domain/          pure TypeScript: types, money, units, pricing, text, catalog-match, order-actions,
                     order-state, voice-parser, voice-interpretation, voice-reply, languages,
                     demo-catalog   (unit-tested)
lib/server/          config/mode validation, firebase-admin, auth, http wrapper, rate limit,
                     services/{stores,team,orders,inventory,voice,voice-turns,common},
                     sarvam/{client,audio,transcribe,interpret,speak}, demo/seed
lib/client/          firebase web init, api client, IndexedDB store, hooks, catalog cache
lib/validation/      zod schemas for every request and action
scripts/             demo-server.mjs (runs against local emulators only, whatever is in .env)
docker/              Firebase emulator image + entrypoint
tests/               unit · integration · security · e2e (Playwright) · fixtures (scripted Sarvam) · live (billable)
firestore.rules, firestore.indexes.json, firebase.json, Dockerfile, docker-compose*.yml, .env.example
```

## Technology stack

| Layer | Choice (pinned in `package.json` / lockfile) |
| --- | --- |
| App | Next.js 16.4 (App Router, standalone output, `proxy.ts` security headers), React 19.3, TypeScript 5 |
| Styling | Tailwind CSS 4.3 with the DESIGN.md tokens, Inter (self-hosted via `@fontsource-variable/inter`), Lucide icons |
| Auth & data | Firebase Authentication (Google sign-in and email/password) and Cloud Firestore. Firebase JS SDK 13 on the client, Firebase Admin 14 on the server |
| Validation | zod 4 |
| Voice (Sarvam) | `saaras:v4`, `sarvam-105b-conversations` and `bulbul:v4-flash` over HTTPS with native `fetch`; Web Audio in the browser. No SDK. |
| Voice (demo) | Web Speech API plus BoloCart's deterministic Hinglish/Hindi parser |
| Local storage | IndexedDB (a small hand-written wrapper) |
| Tests | Vitest 5, `@firebase/rules-unit-testing`, Playwright 1.65, Firebase Emulator Suite (`firebase-tools` 15.37 via `npx`) |
| Containers | Docker multi-stage, non-root app image; emulator image with Node 22 + Java 21 + `firebase-tools` 15.37 |
| Dev tooling | Claude Code for implementation; Wispr Flow for voice-driven prompting and requirements |

## Live mode configuration

Live mode uses a real Firebase project and, optionally, Sarvam voice. The two are independent: Sarvam voice also works in demo mode.

```bash
cp .env.example .env          # set APP_MODE=live and fill in the values below
docker compose -f docker-compose.live.yml up --build
```

At startup the configuration is validated. Missing or contradictory values make `/api/health` return `config_error` with the exact variable names. Without Docker, run `npm ci && npm run build && npm start` with the same environment.

### Environment variables

All values are read **at runtime**; nothing is baked into the image. `.env.example` documents every variable.

| Variable | Needed for | Purpose |
| --- | --- | --- |
| `APP_MODE` | all | `demo` (default) or `live` |
| `APP_PORT`, `AUTH_EMULATOR_PUBLIC_PORT`, `FIRESTORE_EMULATOR_PUBLIC_PORT`, `EMULATOR_UI_PORT` | Docker | Host ports (defaults 3000 / 9099 / 8080 / 4000) |
| `EMULATOR_PUBLIC_HOST` | demo, optional | Host the *browser* uses for the emulators (defaults to the page's hostname) |
| `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` | demo | Server-side emulator addresses (set by Compose; default `127.0.0.1:8080` / `:9099`) |
| `DEMO_SEED` | demo, optional | `off` disables the demo seed |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID` | live | Firebase web config (public by design, served at runtime) |
| `FIREBASE_PROJECT_ID` | live | Admin project ID |
| `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | live, optional | Service account (server only). Leave both empty to use Application Default Credentials |
| `VOICE_PROVIDER` | optional | `browser` (free demo voice) or `sarvam`. `auto` means `browser`: a key alone never starts paid voice. `bolna` is no longer supported and is reported as an error. |
| `SARVAM_API_KEY` | Sarvam voice | Server only. Never use a `NEXT_PUBLIC_` name for it. |
| `SARVAM_CHAT_MODEL` | optional | `sarvam-105b-conversations` (default) or `sarvam-105b` |
| `VOICE_MAX_RECORDING_SECONDS`, `VOICE_DAILY_TURN_LIMIT`, `VOICE_DAILY_SECONDS_LIMIT` | optional | Cost controls: 25 s per turn, 300 turns and 3,600 recorded seconds per store per day |
| `NODE_OPTIONS` | Vercel only | `--experimental-require-module`. Vercel's Node runtime otherwise refuses `require()` of the ES-module-only `jose`, which `firebase-admin` → `jwks-rsa` loads (Docker's Node 22 allows it). |

### Firebase setup

1. Create a Firebase project and a **Web app**. Copy its config into the `NEXT_PUBLIC_FIREBASE_*` variables.
2. **Authentication → Sign-in method:** enable **Google**. Live mode shows only “Continue with Google”; email/password sign-in is kept for the demo emulator accounts. Under **Settings → Authorized domains**, add your app's domain (`localhost` is there by default).
3. **Firestore:** create the database (a region near India, e.g. `asia-south1`).
4. Deploy the rules and indexes from this repo: `npx firebase-tools@15.37.0 login`, then `npx firebase-tools@15.37.0 deploy --only firestore:rules,firestore:indexes --project <id>`. Use your own login: the default Admin SDK service account can publish rules but is not allowed to create indexes or check enabled APIs (seen on 29 Nov 2026).
5. Server credentials: **Project settings → Service accounts → Generate new private key**. Put `client_email` and `private_key` in `.env` (keep `\n` escapes, wrap in quotes), **or** run on a platform with Application Default Credentials. Never commit the JSON key.
6. Start in live mode, sign in with Google as the owner, and create the store (optionally with the sample catalog). Helpers sign in with Google and join with the owner's invitation code.

### Voice setup (Sarvam)

1. Create a key in the [Sarvam dashboard](https://indus.sarvam.ai).
2. Set `VOICE_PROVIDER=sarvam` and `SARVAM_API_KEY` in the server environment, then restart.
3. The mic card now says “Voice by Sarvam”. No agent, callback URL or tunnel is needed.

To try it on local demo data without editing any `.env`, see [Run the demo without Docker](#run-the-demo-without-docker). How a turn works, what is checked and the language results: [docs/voice-agent.md](docs/voice-agent.md).

### Hosted deployment (Vercel)

The November version at https://bolocart.vercel.app was deployed this way on 29–30 Nov 2026. This build has not been deployed. Firebase still provides Auth and Firestore; Vercel only runs the Next.js server. Firebase App Hosting would need the Blaze plan.

1. `npx vercel@68.0.0 login`, then `npx vercel@68.0.0 link --yes --project bolocart`. `.vercelignore` keeps `.env` and keys out of the upload.
2. Add the live variables above as **Production** environment variables. Use `--sensitive` for `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` and `SARVAM_API_KEY`. Also set `APP_MODE=live` and `NODE_OPTIONS=--experimental-require-module`. Choose `VOICE_PROVIDER` and the voice limits deliberately; old `BOLNA_*` variables can be deleted.
3. Project settings: Node.js **22.x**, function region **bom1** (Mumbai, next to Firestore `asia-south1`).
4. `npx vercel@68.0.0 deploy --prod`, then check `https://<domain>/api/health` → `"mode":"live"`.
5. Add the domain to **Firebase → Authentication → Settings → Authorized domains**.

This repository is not connected to a Vercel project, so pushing here deploys nothing. Rate limits are in memory per instance (see limitations).

## Testing

All of these were run during development; results are listed in the final section of [ARCHITECTURE.md](ARCHITECTURE.md#verification-status).

```bash
npm ci
npm run lint && npm run typecheck
npm test                      # unit
npm run test:integration      # starts Firebase emulators (needs Java 21) → integration + security

# browser tests, against the isolated demo stack
npx playwright install chromium
npm run emulators                             # terminal 1
npm run voice:fixture                         # terminal 2: scripted Sarvam answers, no key
npm run build && npm run demo -- --voice fixture --prod    # terminal 3
npm run demo -- --port 3101 --prod            # terminal 4, after the build: no-key demo for the practice tests
E2E_BASE_URL=http://localhost:3000 E2E_NO_KEY_URL=http://localhost:3101 npm run test:e2e    # terminal 5
```

Without `E2E_NO_KEY_URL` the practice tests that need a no-key app are reported as skipped. The browser tests use demo stock (six packets of Maggi 70 g), so restart the emulators and the app after a few runs. `npm run voice:check` makes real, billable Sarvam calls and asks for a rupee limit; no other test does.

| Suite | Covers |
| --- | --- |
| `tests/unit` | Billing maths, units, parser and engine; the ₹140 → ₹120 scenario; grounding checks and every failure seen live; replies in 12 styles; provider choice; Sarvam request contract and error mapping; the practice order's totals and which configurations offer it |
| `tests/integration` | Billing: exact deduction, duplicate and competing finalization, stale revision or price, cancel, void, receipts. Voice turns: one effect per turn, late results after edit/send/cancel/removal, clipped speech, provider failure, limits, 200 kg, deliveries |
| `tests/security` | Missing or invalid tokens, users without a store, helper → owner-only endpoints, cross-store isolation (looks like not found), invitation reuse/expiry/guessing, revocation of queued writes; **Firestore rules** with the Emulator Suite |
| `tests/e2e` | Two signed-in phones: typed and spoken orders, one bill, offline draft, lost connection, blocked mic, solo owner, delivery. The microphone check with silent, faint, clear and refused microphones. The queue search with two helpers, look-alike numbers, new arrivals and a bill finalized during a search, also at 320 px. The practice order: both packs, Undo, restart, exit, reload, Back, offline and an existing draft, with every emulator document and the phone's storage compared before and after. Every main screen at 360, 390 and 1280 px, 44 px targets, 200 % text, keyboard only |

## API summary

All routes are JSON under `/api`. They require `Authorization: Bearer <Firebase ID token>` except `health` and `config`. Voice turns are uploaded as multipart form data. The store is always derived from the caller's membership, never from the request.

| Route | Who | Purpose |
| --- | --- | --- |
| `GET /api/health`, `GET /api/config` | public | Readiness (mode, seed, config errors), public runtime config |
| `GET /api/me`, `PATCH /api/me/profile` | user / member | Identity, membership, store; edit display name |
| `POST /api/stores`, `PATCH /api/stores`, `GET /api/stores/usage` | user / owner | Create store (+ sample catalog); settings; voice usage today |
| `POST /api/team/invite`, `…/invite/revoke`, `…/join/preview`, `…/join`, `…/revoke` | owner / user | Invitation codes, atomic join, remove helper |
| `GET /api/catalog` | member | Helper-safe catalog (no stock or revenue) |
| `POST /api/products`, `PATCH /api/products/[id]` | owner | Create (opening stock → ledger) / update (price → new price version) |
| `POST /api/inventory/receipts`, `PATCH …/receipts/[id]`, `POST /api/inventory/receive`, `POST /api/inventory/adjust` | owner | Stock receipts (voice/manual) and adjustments |
| `POST /api/orders`, `PATCH /api/orders/[id]` | member | Create draft (client ID, idempotent); apply an action batch (`actionId`, `expectedRevision`) |
| `POST /api/orders/[id]/submit` · `/return` · `/cancel` | creator / owner | Lifecycle (submit is idempotent on `submissionId`) |
| `GET /api/orders/[id]/review`, `POST /api/orders/[id]/finalize` | owner | Server quote; atomic, idempotent finalization |
| `POST /api/bills/[id]/void` | owner | Reversal with selective restock |
| `POST /api/voice/transcript` | member | Demo/typed voice: transcript → parser → validated actions |
| `POST /api/voice/turn` | member | One recording → one validated edit of the caller's own draft (`turnId` makes it repeat-safe) |
| `GET /api/voice/turn/[id]`, `DELETE /api/voice/turn/[id]` | the speaker | What happened to a turn; cancel one that is still running |
| `POST /api/voice/turn/[id]/speech` | the speaker | Streamed speech for that turn's stored reply |

Errors use the shape `{ code, message, requestId, fields? }` with stable codes: `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `VALIDATION_FAILED` 422, `REVISION_CONFLICT` / `INVALID_STATE` / `INSUFFICIENT_STOCK` / `STALE_PRICE` / `UNRESOLVED_ITEMS` / `OVERRIDE_PENDING` / `UNUSUAL_QUANTITY` / `IDEMPOTENCY_MISMATCH` 409, `RATE_LIMITED` 429, `VOICE_IN_PROGRESS` / `VOICE_CANCELLED` 409, `AUDIO_INVALID` 422, `VOICE_TIMEOUT` 504, `VOICE_UNAVAILABLE` / `VOICE_BUSY` / `VOICE_QUOTA` / `CONFIG_ERROR` 503.

## Security considerations

- **Authorization:** deny by default. Server-side role, ownership and state checks run on every request. The Admin SDK bypasses rules, so every service authorizes explicitly. Helpers cannot finalize, approve prices, change the catalog or invite, even with direct API calls (tested).
- **Firestore rules:** no client writes anywhere. Helpers read only their own orders. Invitations, voice sessions and idempotency records are backend-only (tested with the Emulator Suite).
- **Secrets** stay server-side and are read at runtime. `.env`, keys and service-account files are git- and docker-ignored. The Sarvam key never reaches the browser, a log or a response.
- **Abuse controls:** zod validation and a body cap that stops reading early (64 KB, or about 1 MB for a recording); per-user/IP rate limits; invitation guessing limits; voice limits per minute, per day and at once, checked before any paid call.
- **Headers:** CSP, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and `Permissions-Policy: microphone=(self)`. CSRF does not apply, because the API uses Bearer tokens, not cookies.
- **Privacy:** the mic records only during an intentional session. The microphone check measures the level and drops each sample at once. BoloCart stores no audio and keeps only a short “heard” line on the draft for review. Customer phone numbers are never stored. Logs contain request IDs, routes, status codes and timings, never bodies, tokens or receipts.
- **Audit log:** store creation, invitations, joins and removals, submissions, price-override decisions, finalization, voids, price changes, stock receipts and adjustments.

No MVP should be considered vulnerability-free without independent security testing.

## Implemented vs planned

| Implemented (P0 + most P1) | Planned / not built |
| --- | --- |
| Everything in [Core features](#core-features), the demo seed, Docker demo + live compose, rules/indexes, tests | Voice business queries (“aaj ki sale?”), installable PWA, background push notifications |
| Configurable per-product tax (inclusive/exclusive), discounts, payment recording | GST-compliant invoices, real payments, automated WhatsApp Business delivery |
| Sarvam voice in 11 languages plus Hinglish, checked with synthetic speech | The same with real speakers, phones and shop noise; more languages; longer live streaming sessions |

## Known limitations

See [docs/limitations.md](docs/limitations.md). Key items:
- Sarvam voice was checked with synthetic speech only, not with people or real phones.
- `docker compose up` runs demo mode with the free demo voice. No credentials are included in this repository.
- The browser mic needs HTTPS or localhost.
- Rate limiting is in-memory (single instance).
- Demo voice is rule-based, not AI.

## Submission links

| Item | Link |
| --- | --- |
| Source code | https://github.com/UX-ankit1514/BoloCart-Sarvam |
| Demo video of this build | _To be recorded_ |
| Hosted version of this build | _Not deployed_ |
| November version, for comparison | [Video](https://youtu.be/lCN7rlQtSdA) · [app](https://bolocart.vercel.app) · older voice stack, not evidence for this build |
| Hackathon notes | [docs/hackathon.md](docs/hackathon.md) |

**Wispr Flow** was used as the voice interface for development: dictating requirements and prompts to Claude Code, and describing UI changes and bugs. The typed-command box in the app also accepts Wispr Flow dictation on supported devices.

## License

No license has been chosen yet. The code is public to read; please ask before reusing it.
