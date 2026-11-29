# BoloCart — Speak. Bill. Manage.

**Voice-first billing and inventory for Indian kirana stores.** A helper speaks a customer's order into their phone, sends a structured draft to the owner, and the owner verifies and finalizes it. One tap saves an accurate digital receipt and deducts inventory atomically. The app works on two ordinary smartphones, with no special billing hardware.

Project: Wispr × Scaler Hackathon, Round 2 · Status: **functional MVP** (see [what is implemented](#implemented-vs-planned) and [known limitations](docs/limitations.md))

**Live app:** https://bolocart.vercel.app runs in live mode, with Google sign-in, a real Firebase project and Bolna AI voice. Open it on a phone, tap **Continue with Google**, then create a store or join one with an invitation code. Reviewers who want the self-contained demo with seeded data use `docker compose up` below.

```bash
git clone https://github.com/UX-ankit1514/Bolocart.git bolocart && cd bolocart
docker compose up          # demo mode, no .env and no paid credentials needed
# open http://localhost:3000 and tap “Use Owner · Ramesh” or “Use Helper · Rahul”
```

---

## Contents

[Problem](#problem) · [Users](#who-it-is-for) · [Screenshots](#screenshots) · [Features](#core-features) · [Quick start](#quick-start-docker) · [Demo mode](#demo-mode-what-is-real) · [Architecture](#technical-architecture) · [Tech stack](#technology-stack) · [Live mode](#live-mode-configuration) · [Environment variables](#environment-variables) · [Firebase setup](#firebase-setup) · [Bolna setup](#bolna-voice-agent-setup) · [Testing](#testing) · [API](#api-summary) · [Security](#security-considerations) · [Limitations](#known-limitations) · [Submission links](#submission-links)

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

## Screenshots

Mobile screens at 390 × 844, taken from the running Docker demo by `tests/e2e/screens.spec.ts`.

| Helper: new order | Helper: clarification | Owner: home | Owner: bill review |
| --- | --- | --- | --- |
| ![](docs/screenshots/02-helper-new-order.png) | ![](docs/screenshots/03-helper-clarification.png) | ![](docs/screenshots/05-owner-home.png) | ![](docs/screenshots/06-owner-review.png) |
| **Receipt** | **Inventory** | **Receive stock (voice)** | **Team & invite code** |
| ![](docs/screenshots/07-receipt.png) | ![](docs/screenshots/08-inventory.png) | ![](docs/screenshots/10-receive-stock.png) | ![](docs/screenshots/11-team.png) |

The layout of owner home and team follows the product owner's wireframes. The visual language is the light “Open Air” design system in [DESIGN.md](DESIGN.md).

## Core features

| Area | What works today |
| --- | --- |
| **Voice ordering** | Mic button with live state (ready, connecting, listening, processing, clarify, error). It runs in one of two real modes. **Live AI:** the Bolna Web Call SDK with Sarvam STT/TTS and an LLM calling authorized backend tools. **Demo voice:** browser speech recognition (Hinglish `en-IN` / Hindi `hi-IN`) feeding a server-side rule-based Hinglish parser. A typed-command box works everywhere, including with Wispr Flow dictation. |
| **Understanding Hinglish** | Products, aliases (`aata`/`atta`/`आटा`), quantities (`aadha kilo`, `ek paav`, `dedh`, `do sau`), units, pack sizes (`70 gram wali Maggi`), spoken prices (`220 rupaye kilo`), corrections (`Nahi, do Maggi nahi, ek Maggi`, `Atta aadha kilo kar do`), removal (`chawal hata do`), `ek aur Kurkure`, undo and `total kitna hua`. Everything resolves only against the store catalog, so the app never invents a product. |
| **Clarification** | Ambiguous items (Maggi 35 g vs 70 g, Kurkure ₹10/₹20, Pepsi 500/750 ml, dal variants) stay in the draft with tap-to-choose chips. You can also say `20 rupaye wala`. Unknown items are kept for review and block billing. |
| **Safety checks** | Unusual quantities such as `Dal 200 kg` are kept exactly as spoken and flagged for confirmation. Pack size is kept separate from count: “two 500 ml bottles” is 2 × the 500 ml SKU. |
| **Helper → owner sync** | Each customer gets their own order ID and number. **Send to owner** is idempotent (a stable submission ID). The owner's queue updates in real time through Firestore listeners, with no refresh needed (measured at 4–8 ms after the acknowledged send in local E2E runs). |
| **Owner review** | Server-computed quote: catalog price, stale-price detection, stock availability and shortage, approve or reject helper price proposals, set a bill-only rate, edit or add items, discount, payment method and status (recorded only), and return to the helper with a note or cancel. **Confirm & generate bill** stays disabled until every blocking issue is resolved. |
| **Finalization** | One Firestore transaction re-checks membership, state, revision, price versions, approvals and stock, then writes the invoice snapshot, stock decrements, ledger movements, order status, idempotency record and audit entry. A double tap or retry returns the same bill, and stock is deducted once. |
| **Receipts** | Immutable snapshot with a sequential number (`BC-000123`). Print or save as PDF, WhatsApp click-to-chat (the phone number is optional, confirmed first and never stored), copy text, and native share. You can reopen any bill and share it again. |
| **Inventory** | Catalog CRUD with aliases, variants, pack sizes and per-product tax mode. Opening stock is recorded as a ledger movement. Voice or manual **receive stock** with owner confirmation (idempotent). Adjustments for damage, wastage, missing stock, returns and corrections can never go negative. Low-stock and out-of-stock indicators, plus a per-product movement history. |
| **Bills** | History by date with search, a daily sales total, and **void** with a reversal record that restocks only the goods actually returned. |
| **Team** | 6-character single-use invitation codes that expire after 24 h, can be revoked, and are hash-stored and rate-limited. Atomic join. **Remove access** takes effect on the next request: listeners stop, local data is cleared, and active voice sessions are revoked. |
| **Offline** | Drafts persist in IndexedDB per user and store. Offline edits apply locally with the same engine and catalog cache, then sync on reconnect with stable action IDs. A pending send keeps its original submission ID and retries automatically. *Saved on this device*, *Waiting to sync* and *Sent* are shown as separate states. |

## Quick start (Docker)

**Requirements:** Docker with Compose v2.24 or newer. No Node.js, Java or Firebase account is needed.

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

### Demo accounts (synthetic, emulator only)

Password for all of them: **`demo1234`**. The login screen has one-tap buttons for each account.

| Account | Role | Use it to |
| --- | --- | --- |
| `owner@bolocart.demo` | Owner (Ramesh) | Review and finalize bills, inventory, team, settings |
| `helper1@bolocart.demo` | Helper (Rahul) | Create and send orders |
| `helper2@bolocart.demo` | Helper (Amit) | Second helper, for simultaneous orders |
| `newhelper@bolocart.demo` | Not a member yet (Priya) | Try **Join with an invitation code** using **`KRN842`** (single use, valid 30 days) |

The demo store is “Sharma Kirana Store”. It has 29 synthetic products with illustrative prices (e.g. rice ₹200/kg, toor dal ₹100/kg). Several products are deliberately ambiguous (Maggi 35 g/70 g, Kurkure, Lay's, Pepsi, milk), and three products start below their low-stock threshold.

### Two-phone walkthrough (about 3 minutes)

1. Open the app in two browsers or profiles, or on two phones on the same Wi-Fi via `http://<your-computer-LAN-IP>:3000`. Sign in as **Helper · Rahul** in one and **Owner · Ramesh** in the other.
2. **Helper:** tap the mic and say *“Aadha kilo chawal, aadha kilo dal, ek Diet Coke aur do packet Maggi”*, or tap **Type a command instead** and paste it. Maggi asks *Which one?*, so tap **70 g** or say *“20 rupaye wala”*. Then try *“Maggi ek kar do”* or *“chawal hata do”*.
3. **Helper:** tap **Send to owner**. The owner's phone shows the order instantly.
4. **Owner:** tap **Review bill**, change a quantity, and approve a price if the helper said *“… 220 rupaye kilo”*. Pick Cash/UPI, then tap **Confirm & generate bill**. The receipt appears with **WhatsApp** and **Print / PDF**.
5. **Owner → Inventory:** rice dropped by exactly 500 g, and the movement history shows the sale. Try **Receive stock** with *“Aaj 50 kilo cheeni, 20 kilo aata aur 30 packet Kurkure aaye hain”*.
6. **Owner → Team:** generate a code, sign in as `newhelper@…` elsewhere and join, then **Remove access** and watch that session lose access immediately.

> The browser microphone needs a **secure context**. It works on `http://localhost` and on HTTPS. Phones opening the plain-HTTP LAN URL get everything except the mic; they can use the typed-command box. For mic on a phone, put the app behind HTTPS (a deploy or a tunnel such as `cloudflared tunnel --url http://localhost:3000`).

## Demo mode: what is real

| Real in demo mode | Simulated or substituted (and labeled in the UI) |
| --- | --- |
| Email/password sign-in (Auth emulator), roles and server-side authorization | Firebase runs as **local emulators** (`demo-bolocart`), not a cloud project |
| Real-time owner–helper sync, offline queue and idempotent send | Data is **synthetic** (store, people, catalog, prices) |
| Server-side billing math, the atomic finalize transaction, stock deduction, ledger, low stock and void/restock | **Voice:** without Bolna credentials, the mic uses the browser's speech recognition and a **rule-based parser (no AI)**. Chrome sends that audio to its own speech service. The badge reads “Demo voice”. |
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
  UI -. "live voice (WebRTC)" .-> BOLNA["Bolna agent<br/>Sarvam STT/TTS + LLM"]
  API -- "mint short-lived session" --> BOLNA
  BOLNA -- "tool calls: Bearer secret + session token" --> API
```

- **All writes go through the server.** Firestore security rules deny every client write. The browser only reads what the rules allow: owners read their store, and helpers read only their own orders. Every API request verifies the Firebase ID token and re-reads the **current** membership, so revocation is immediate.
- **One engine for every input.** Manual taps, demo voice and the live Bolna agent all produce the same `OrderAction` schema. That schema passes zod validation and then the pure engine in `lib/domain` (catalog matching, unit normalization, pricing, overrides, undo). AI output is treated as an untrusted proposal: voice can edit the current draft, but it can never send, approve prices or finalize.
- **Money and quantity** are integers: paise, grams, millilitres and sellable units. The line amount is `round_half_up(qty × rate / unitsPerSellUnit)` computed with BigInt.
- **Finalization** is a single transaction with idempotency keys. Invoices are immutable snapshots, and later price changes never alter past bills.

The full design is in [ARCHITECTURE.md](ARCHITECTURE.md), and the voice integration in [docs/voice-agent.md](docs/voice-agent.md).

```text
app/                 pages (owner/*, helper/*, login, register, onboarding, join) + app/api/** route handlers
components/          UI primitives (DESIGN.md tokens), shell/dock, billing, voice, owner widgets
lib/domain/          pure TypeScript: types, money, units, pricing, text, catalog-match, order-actions,
                     order-state, voice-parser, demo-catalog   (unit-tested)
lib/server/          config/mode validation, firebase-admin, auth, http wrapper, rate limit,
                     services/{stores,team,orders,inventory,voice,common}, demo/seed
lib/client/          firebase web init, api client, IndexedDB store, hooks, catalog cache
lib/validation/      zod schemas for every request and action
config/              sanitized Bolna agent template
scripts/             bolna-sync-agent.ts (create the agent in your Bolna account)
docker/              Firebase emulator image + entrypoint
tests/               unit · integration · security (API + rules + voice tools) · e2e (Playwright)
firestore.rules, firestore.indexes.json, firebase.json, Dockerfile, docker-compose*.yml, .env.example
```

## Technology stack

| Layer | Choice (pinned in `package.json` / lockfile) |
| --- | --- |
| App | Next.js 16.4 (App Router, standalone output, `proxy.ts` security headers), React 19.3, TypeScript 5 |
| Styling | Tailwind CSS 4.3 with the DESIGN.md tokens, Inter (self-hosted via `@fontsource-variable/inter`), Lucide icons |
| Auth & data | Firebase Authentication (Google sign-in and email/password) and Cloud Firestore. Firebase JS SDK 13 on the client, Firebase Admin 14 on the server |
| Validation | zod 4 |
| Voice (live) | `@bolna/web-call` 3.0.1 (lazy-loaded) → Bolna agent with Sarvam `saaras:v4` STT, an LLM (template: Gemini 2.5 Flash) and Sarvam `bulbul:v4-flash` TTS |
| Voice (demo) | Web Speech API plus BoloCart's deterministic Hinglish/Hindi parser |
| Local storage | IndexedDB (a small hand-written wrapper) |
| Tests | Vitest 5, `@firebase/rules-unit-testing`, Playwright 1.65, Firebase Emulator Suite (`firebase-tools` 15.37 via `npx`) |
| Containers | Docker multi-stage, non-root app image; emulator image with Node 22 + Java 21 + `firebase-tools` 15.37 |
| Dev tooling | Claude Code for implementation; Wispr Flow for voice-driven prompting and requirements |

## Live mode configuration

Live mode uses a real Firebase project and, optionally, a real Bolna agent.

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
| `VOICE_PROVIDER` | optional | `auto` (Bolna if fully configured, else demo voice), `browser` or `bolna` (startup fails if Bolna is incomplete) |
| `BOLNA_API_KEY`, `BOLNA_AGENT_ID` | live voice | Server-side key and agent for minting web-call sessions |
| `BOLNA_TOOL_AUTH_SECRET` | live voice | App-generated secret of 24+ characters, sent by Bolna as `Authorization: Bearer …` on tool calls |
| `BOLNA_CALLBACK_BASE_URL` | live voice | Public HTTPS base URL Bolna calls (deploy or tunnel); used by `npm run bolna:sync-agent` |
| `BOLNA_API_BASE_URL` | optional | Defaults to `https://api.bolna.ai` |
| `NODE_OPTIONS` | Vercel only | `--experimental-require-module`. Vercel's Node runtime otherwise refuses `require()` of the ES-module-only `jose`, which `firebase-admin` → `jwks-rsa` loads (Docker's Node 22 allows it). |
| `VOICE_MAX_SESSION_SECONDS`, `VOICE_IDLE_TIMEOUT_SECONDS`, `VOICE_DAILY_SESSION_LIMIT` | optional | Cost controls (defaults 90 s, 20 s, 100 sessions per store per day). With Bolna, silence is enforced by the agent's `hangup_after_silence` and the idle value is unused. |

The direct Sarvam/Claude/Gemini keys listed as optional in the PRD are **not used** by this implementation, because all AI runs inside the Bolna agent. They are therefore intentionally left out.

### Firebase setup

1. Create a Firebase project and a **Web app**. Copy its config into the `NEXT_PUBLIC_FIREBASE_*` variables.
2. **Authentication → Sign-in method:** enable **Google**. Live mode shows only “Continue with Google”; email/password sign-in is kept for the demo emulator accounts. Under **Settings → Authorized domains**, add your app's domain (`localhost` is there by default).
3. **Firestore:** create the database (a region near India, e.g. `asia-south1`).
4. Deploy the rules and indexes from this repo: `npx firebase-tools@15.37.0 login`, then `npx firebase-tools@15.37.0 deploy --only firestore:rules,firestore:indexes --project <id>`. Use your own login: the default Admin SDK service account can publish rules but is not allowed to create indexes or check enabled APIs (seen on 29 Nov 2026).
5. Server credentials: **Project settings → Service accounts → Generate new private key**. Put `client_email` and `private_key` in `.env` (keep `\n` escapes, wrap in quotes), **or** run on a platform with Application Default Credentials. Never commit the JSON key.
6. Start in live mode, sign in with Google as the owner, and create the store (optionally with the sample catalog). Helpers sign in with Google and join with the owner's invitation code.

### Bolna voice agent setup

Summary below; the full guide with troubleshooting is in [docs/voice-agent.md](docs/voice-agent.md).

1. Get a Bolna API key at [platform.bolna.ai](https://platform.bolna.ai). (Web-call session minting worked on a standard account on 29 Nov 2026. If the SDK reports `at_capacity` with scope `not_enabled`, ask Bolna to enable web calls.)
2. Expose the app over **public HTTPS** (deploy, or `cloudflared tunnel --url http://localhost:3000`) and set `BOLNA_CALLBACK_BASE_URL` to that URL.
3. Generate the tool secret: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` → `BOLNA_TOOL_AUTH_SECRET`.
4. Create the agent from the sanitized template `config/bolna-agent.template.json`. Run `npm run bolna:sync-agent -- --dry-run` to inspect the payload, then `npm run bolna:sync-agent`. The script prints the new `agent_id`; put it in `BOLNA_AGENT_ID`. A `cloudflared` quick-tunnel URL changes every time it restarts: set the new URL in `.env`, then run `npm run bolna:sync-agent -- --update`.
5. Restart. The voice chip changes from “Demo voice” to “Live AI voice (Bolna)”.

**How the provider callback is secured.** When the mic is tapped, the server mints a Bolna web-call session and a 256-bit, single-user **session token** bound to that user, store and draft, with an expiry. The server builds the `user_data` itself (client values are ignored). The agent prompt passes `{{session_token}}` into every tool call. `POST /api/voice/tools/<tool>` requires **both** the shared Bearer secret **and** a valid, unexpired, unrevoked session token. It re-checks the user's membership, binds tools to the session mode, de-duplicates identical callbacks within 3 s, and validates the payload with zod before it reaches the domain engine.

### Hosted deployment (Vercel)

The live app at https://bolocart.vercel.app was deployed this way on 29–30 Nov 2026. Firebase still provides Auth and Firestore; Vercel only runs the Next.js server. Firebase App Hosting would need the Blaze plan.

1. `npx vercel@68.0.0 login`, then `npx vercel@68.0.0 link --yes --project bolocart`. `.vercelignore` keeps `.env` and keys out of the upload.
2. Add the live variables above as **Production** environment variables. Use `--sensitive` for `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `BOLNA_API_KEY` and `BOLNA_TOOL_AUTH_SECRET`. Also set `APP_MODE=live` and `NODE_OPTIONS=--experimental-require-module`. The hosted app uses `VOICE_DAILY_SESSION_LIMIT=30`.
3. Project settings: Node.js **22.x**, function region **bom1** (Mumbai, next to Firestore `asia-south1`).
4. `npx vercel@68.0.0 deploy --prod`, then check `https://<domain>/api/health` → `"mode":"live"`.
5. Add the domain to **Firebase → Authentication → Settings → Authorized domains**.
6. Set `BOLNA_CALLBACK_BASE_URL=https://<domain>` and run `npm run bolna:sync-agent -- --update`, so the agent's tools call the hosted app instead of a tunnel.

Git pushes do not trigger deployments on this project; deploy with the CLI. Rate limits are in memory per instance (see limitations).

## Testing

All of these were run during development; results are listed in the final section of [ARCHITECTURE.md](ARCHITECTURE.md#verification-status).

```bash
npm ci
npm run lint && npm run typecheck
npm test                      # unit: pricing (PRD §32.3), units, catalog matching, parser + engine (PRD §12 / README utterances)
npm run test:integration      # starts Firebase emulators (needs Java 21) → integration + security suites
npx playwright install chromium
E2E_BASE_URL=http://localhost:3000 npm run test:e2e   # against a running stack (docker compose up)
```

| Suite | Covers |
| --- | --- |
| `tests/unit` | ₹ calculations incl. PRD §32.3 table, rounding, tax inclusive/exclusive, discount bounds, overrides, unit normalization; parsing of every PRD/README voice example (Hindi Devanagari too), clarification, corrections, undo, permissions in the engine |
| `tests/integration` | Draft/submitted orders don't touch stock; finalize deducts exactly; duplicate and concurrent finalize → one invoice; two orders racing for the last stock → one succeeds, stock never negative; stale revision, stale price, pending override, unresolved items and unusual quantity all block billing; cancel leaves stock unchanged; void restocks only returned goods; stock receipt and adjustment idempotency |
| `tests/security` | Missing or invalid tokens, users without a store, helper → owner-only endpoints, cross-store isolation (looks like not found), invitation reuse/expiry/guessing, revocation of queued writes, Bolna tool auth (secret, session, expiry, duplicate callbacks, invalid AI output, mode binding); **Firestore rules** with the Emulator Suite |
| `tests/e2e` | PRD §32.5 two-device flow (helper voice order → live owner queue → owner edit → finalize → helper sees *Finalized* → exact stock deduction) and a screen tour |

## API summary

All routes are JSON under `/api`. They require `Authorization: Bearer <Firebase ID token>` except `health`, `config` and Bolna's tool callbacks. The store is always derived from the caller's membership, never from the request.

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
| `POST /api/voice/session`, `POST /api/voice/session/[id]/end` | member | Mint/end a Bolna web-call session bound to a draft |
| `POST /api/voice/tools/[tool]` | Bolna | Agent tools (Bearer secret + session token) |

Errors use the shape `{ code, message, requestId, fields? }` with stable codes: `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `VALIDATION_FAILED` 422, `REVISION_CONFLICT` / `INVALID_STATE` / `INSUFFICIENT_STOCK` / `STALE_PRICE` / `UNRESOLVED_ITEMS` / `OVERRIDE_PENDING` / `UNUSUAL_QUANTITY` / `IDEMPOTENCY_MISMATCH` 409, `RATE_LIMITED` 429, `VOICE_UNAVAILABLE` / `CONFIG_ERROR` 503.

## Security considerations

- **Authorization:** deny by default. Server-side role, ownership and state checks run on every request. The Admin SDK bypasses rules, so every service authorizes explicitly. Helpers cannot finalize, approve prices, change the catalog or invite, even with direct API calls (tested).
- **Firestore rules:** no client writes anywhere. Helpers read only their own orders. Invitations, voice sessions and idempotency records are backend-only (tested with the Emulator Suite).
- **Secrets** stay server-side and are read at runtime. `.env`, keys and service-account files are git- and docker-ignored. Bolna's API key never reaches the browser; the browser gets only a ~120 s single-use web-call session.
- **Abuse controls:** zod validation and a 64 KB body cap on every request; per-user/IP rate limits; invitation guessing limits; voice daily-session cap, max duration, and a hang-up after the user is silent (enforced by the Bolna agent).
- **Headers:** CSP, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and `Permissions-Policy: microphone=(self)`. CSRF does not apply, because the API uses Bearer tokens, not cookies.
- **Privacy:** the mic records only during an intentional session. BoloCart stores no audio and keeps only a short “heard” line on the draft for review. Customer phone numbers are never stored. Logs contain request IDs, routes, status codes and timings, never bodies, tokens or receipts.
- **Audit log:** store creation, invitations, joins and removals, submissions, price-override decisions, finalization, voids, price changes, stock receipts and adjustments.

No MVP should be considered vulnerability-free without independent security testing.

## Implemented vs planned

| Implemented (P0 + most P1) | Planned / not built |
| --- | --- |
| Everything in [Core features](#core-features), the demo seed, Docker demo + live compose, rules/indexes, tests | Voice business queries (“aaj ki sale?”), installable PWA, background push notifications |
| Configurable per-product tax (inclusive/exclusive), discounts, payment recording | GST-compliant invoices, real payments, automated WhatsApp Business delivery |
| Live Bolna path: session mint, tool endpoints, agent template, sync script; real spoken calls ran end to end on 29 Nov 2026 | Multi-item dictation with the current turn-taking setting (`endpointing: 1300`) is not yet confirmed by a spoken call |

## Known limitations

See [docs/limitations.md](docs/limitations.md). Key items:
- Live Bolna voice works end to end (real calls on 29 Nov 2026), but turn-taking for long multi-item dictation is still being tuned.
- `docker compose up` runs **demo mode** (emulators and demo voice). Live AI voice needs your own Bolna account, a public HTTPS URL and the variables above; no credentials are included in this repository.
- The browser mic needs HTTPS or localhost.
- Rate limiting is in-memory (single instance).
- Demo voice is rule-based, not AI.

## Submission links

| Item | Link |
| --- | --- |
| Public walkthrough video | _to be added before submission_ |
| Deployed app | https://bolocart.vercel.app (live mode: Google sign-in, Firebase, Bolna voice) |
| Idea deck | _to be added before submission_ |

**Wispr Flow** was used as the voice interface for development: dictating requirements and prompts to Claude Code, and describing UI changes and bugs. The typed-command box in the app also accepts Wispr Flow dictation on supported devices.

## License

Not selected yet. Choose a license before publishing the repository.
