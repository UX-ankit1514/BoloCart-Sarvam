# BoloCart architecture (as implemented)

**Status:** implemented MVP, 29–30 November 2026 · **Source of truth for behavior:** [BoloCart.prd](BoloCart.prd) · **Design system:** [DESIGN.md](DESIGN.md) · **Voice:** [docs/voice-agent.md](docs/voice-agent.md) · **Limits:** [docs/limitations.md](docs/limitations.md)

This document replaces the earlier review draft (kept in git history). Where the earlier README/architecture drafts and the PRD disagreed, the PRD won. The decisions are recorded in §2.

## 1. System overview

One mobile-first Next.js application serves both roles. It sits on Firebase Auth and Cloud Firestore (or their local emulators in demo mode), plus an optional Bolna voice agent.

```mermaid
flowchart TD
  H["Helper phone<br/>React UI · IndexedDB drafts"] -->|ID token + JSON| API
  O["Owner phone<br/>React UI"] -->|ID token + JSON| API
  API["Next.js route handlers (Node)<br/>auth · zod · rate limit · services"] --> ENG["lib/domain (pure)<br/>parser · matching · units · pricing · state machine"]
  API -->|"Admin SDK transactions"| DB[("Firestore")]
  H -->|"rules-checked listeners (own orders)"| DB
  O -->|"rules-checked listeners (store data)"| DB
  H & O -->|sign-in| AUTH["Firebase Auth"]
  API -->|verifyIdToken| AUTH
  API -->|"mint web-call session"| B["Bolna agent"]
  H & O -.->|"WebRTC voice"| B
  B -->|"tool calls (secret + session token)"| API
```

- **Writes:** only the server writes, inside Firestore transactions with explicit authorization. Firestore rules deny every client write.
- **Reads:** the browser reads through real-time listeners limited by the rules, plus the API for helper-safe data (catalog) and computed data (review quotes, usage).
- **Configuration** is read at runtime (`lib/server/config.ts`). `APP_MODE=demo` points the Admin SDK and the browser at the emulators; `live` requires and validates real credentials and never falls back to demo mode.

## 2. Decisions reconciled with the PRD

| Topic | Decision |
| --- | --- |
| Order states | PRD set: `DRAFT → PENDING_REVIEW → FINALIZED`, plus `RETURNED_FOR_CORRECTION`, `CANCELLED` and `VOIDED`. Transitions are in `lib/domain/order-state.ts`. A solo owner's **Review & bill** submits their own draft, so the state machine has no shortcut. |
| Collections | PRD §20.1: `invoices` (ID = order ID, so at most one bill per order), top-level `invitations/{sha256(code)}` and `voiceSessions`, plus `idempotency`, `auditLogs`, `stockReceipts`, `usage` and `settings/invite`. |
| API shape | PRD §19.3 paths under `/api`. The store is **derived from the caller's membership** (one store per user in the MVP), never accepted from the client. |
| Voice | PRD §16.4 tool calling. Bolna tools may only change the current draft. A secure session binding exists (§7), so the PRD's “proposal only” fallback was not needed. |
| UI | Structure from the product owner's wireframes (owner home, team); visual skin from DESIGN.md (light theme). |

## 3. Code layout and boundaries

| Path | Responsibility | Rules |
| --- | --- | --- |
| `lib/domain/*` | Types, money, units, pricing/tax, text normalization (Devanagari transliteration and phonetic keys), catalog matching, the **action engine**, order state machine, demo voice parser, demo catalog | Pure TypeScript with no I/O, shared by server, browser (offline) and tests |
| `lib/validation/schemas.ts` | zod schemas for every request and every action | All external input, including AI output, goes through them |
| `lib/server/*` | Config, Admin SDK, auth (`requireMember`), `route()` wrapper (request ID, 64 KB cap, zod, rate limit, error mapping, redacted logs), services, demo seed | Server only. Every service authorizes explicitly. |
| `app/api/**/route.ts` | Thin handlers that call services | — |
| `lib/client/*` | Firebase web init (emulator host = page hostname), API client, IndexedDB store, live hooks, catalog cache | Browser only |
| `components/*`, `app/(pages)` | UI built from DESIGN.md tokens, the role shell/dock, order composer, review, receipt, inventory, team | Role guards are a usability aid; the server enforces the rules |

## 4. Data model (Firestore)

Integers everywhere: paise, grams, millilitres and sellable units.

| Path | Key fields |
| --- | --- |
| `users/{uid}` | `storeId`, `role`. Only a pointer; authority comes from the membership. |
| `stores/{storeId}` | `name`, `preferredLanguage`, `INR`, `Asia/Kolkata`, `ownerId`, `taxEnabled`, `nextOrderNumber`, `nextReceiptNumber`, address, contact, GSTIN |
| `…/members/{uid}` | `role` (`OWNER`/`HELPER`), `status` (`ACTIVE`/`REVOKED`), `displayName`, `revokedAt` |
| `…/products/{id}` | `name`, `aliases[]` (Latin and Devanagari), `category`, `variant`, `packSize`, `baseUnit` (`g`/`ml`/`unit`), `sellUnit`, `unitsPerSellUnit`, `sellingPricePaise`, `priceVersion`, `availableStockBaseUnits`, `lowStockThresholdBaseUnits`, `taxConfiguration`, `isActive` |
| `…/orders/{orderId}` | `orderNumber`, `createdBy`, `status`, `revision`, `items[]`, `history[]` (last 10 snapshots for undo), `appliedActionIds[]` (idempotency, last 50), `submissionId`, `submittedAt`, `returnNote`, `invoiceId`, `estimatedTotalPaise`, `warnings`, `lastHeard`, totals once finalized |
| `…/invoices/{orderId}` | `receiptNumber` `BC-000123`, `storeSnapshot`, `itemSnapshots[]` (rate, amount, tax, price source), totals, payment method and status, `businessDate` (IST), `status` (`ACTIVE`/`VOIDED`), `void` record |
| `…/stockMovements/{id}` | `movementType` (`OPENING_STOCK`, `STOCK_RECEIVED`, `SALE`, `SALE_RETURN`, `WASTAGE`, `ADJUSTMENT`), signed `quantityDeltaBaseUnits`, `previousStock`, `remainingStock`, `sourceId`, `reason`, `performedBy`. IDs are deterministic (`sale_{order}_{product}`, `rcpt_{receipt}_{product}`, `open_{product}`, `return_{invoice}_{product}`, `adj_{key}`), which makes replays harmless. |
| `…/stockReceipts/{id}` | Draft lines (same line shape as orders), `status` `DRAFT`/`CONFIRMED`, `revision` |
| `…/auditLogs`, `…/idempotency`, `…/usage/{date}`, `…/settings/invite` | Audit trail, submit/finalize keys, voice and billing counters, the owner-visible active invite code |
| `invitations/{sha256(code)}` | `storeId`, `role: HELPER`, `status`, `expiresAt`, `usedBy` |
| `voiceSessions/{id}` | `tokenHash`, `uid`, `storeId`, `target`/`targetId`, `mode`, `status`, `expiresAt`, `runId`, duplicate-callback fingerprint |

The indexes are in `firestore.indexes.json`: the queue, helper history, bills by day, movements by product and voice sessions.

**Order line:** keeps what was spoken or typed (`query`, `spokenQuantity`, `spokenUnit`) separately from the resolved SKU and base quantity. It also carries the catalog rate and price version at the time it was added, an optional price `override` bound to the line revision, `unresolved` (reason and candidate products) and `unusualQuantity` (needs acknowledgement).

## 5. Core flows

1. **Draft.** The client generates the order ID. `POST /api/orders` is idempotent and allocates `orderNumber` inside a transaction.
2. **Edit.** `PATCH /api/orders/[id]` carries `{actionId, expectedRevision?, actions[]}`. The service loads the catalog (5 s cache, outside the transaction), then in a transaction re-checks visibility, edit permission and revision, skips already-applied action IDs, runs the engine, writes the items, history and summary, and bumps the revision when something changed. Demo voice (`/api/voice/transcript`) and Bolna tools call the same service.
3. **Send.** `POST …/submit {submissionId, expectedRevision}` runs one transaction: an idempotency record for `submit_{submissionId}`, then `DRAFT|RETURNED → PENDING_REVIEW`. A replay returns the original acknowledgement even after later owner edits; the same submission ID on another order returns `IDEMPOTENCY_MISMATCH`.
4. **Queue.** The owner's Firestore listener (`status == PENDING_REVIEW` ordered by `submittedAt`) shows orders without polling and survives reloads. An in-app toast and bell flag new arrivals.
5. **Review.** `GET …/review` returns a quote: current catalog rate and price version, stale-price flags, effective rate (an approved override bound to the current line revision), amount, tax, aggregated stock and shortage per SKU, a low-after-sale hint, and a `blocking[]` list. The owner edits through the same PATCH endpoint (owner-only actions: approve/reject override, set rate).
6. **Finalize** (FR-BILL-05), one transaction with all reads before writes:
   1. Read the member (active owner), order, invoice, idempotency record, store, and every product on the order.
   2. Replay: return the existing invoice.
   3. Check the state and revision (`REVISION_CONFLICT`) and the price versions against the reviewed quote (`STALE_PRICE` with a fresh quote).
   4. Check for blocking issues (`UNRESOLVED_ITEMS`, `OVERRIDE_PENDING`, `UNUSUAL_QUANTITY`, `INSUFFICIENT_STOCK`).
   5. Compute the bill (BigInt rounding, tax, discount ≤ gross).
   6. Write the invoice snapshot, per-SKU stock decrements, `SALE` movements, `FINALIZED` order and receipt counter, plus the idempotency record, audit entry and usage counters.
   No external calls happen inside the transaction.
7. **Cancel** writes no invoice and no movements. **Void** keeps the invoice, records the reversal and restocks only the quantities returned (`SALE_RETURN`).
8. **Stock receipt:** draft lines from voice or manual entry use the same engine in `receipt` mode (no prices, no unusual flags). Confirm runs one transaction that adds stock, writes `STOCK_RECEIVED` movements and is idempotent per receipt.

## 6. Authentication and authorization

- Email/password Firebase Auth. Each request carries `Authorization: Bearer <ID token>`, verified with the Admin SDK. Without cookies, CSRF does not apply.
- `requireMember` re-reads `users/{uid}` and the **current** `members/{uid}` on every request (never cached). A `REVOKED` member gets 403 on the next call, including replays of offline queued writes.
- The permission matrix (PRD §08) is in `lib/domain/order-state.ts` and in route role guards:
  - Helpers edit and send only their own drafts.
  - Owners edit pending orders, approve overrides, finalize, cancel, void, manage the catalog, stock and team, and see revenue.
- Unknown, out-of-scope and cross-store resources all return the same 404.
- Firestore rules (`firestore.rules`):
  - No client writes.
  - Users can read their own `users` and `members` docs (needed for revocation detection).
  - Owners read store data; helpers read only orders with `createdBy == uid`.
  - `invitations`, `voiceSessions`, `idempotency` and `_meta` are backend-only.
- On revocation the client's membership listener clears that store's IndexedDB data, stops listeners and routes to onboarding.
- **Invitations:**
  - 6-character code from a 31-symbol alphabet; only the SHA-256 is used for lookup.
  - Single use, 24 h expiry; generating a new code revokes the previous one.
  - Redemption is atomic with membership creation, and attempts are limited per user (8 / 10 min) and per IP (30 / 10 min).
  - The owner can see the active code (owner-only `settings/invite`).

## 7. Voice

See [docs/voice-agent.md](docs/voice-agent.md). In short:
- **Demo voice:** browser Web Speech → server parser.
- **Live voice:** a Bolna web call whose server-minted session token (in `user_data`, hashed in `voiceSessions`) and shared Bearer secret authorize tool calls.

In both modes, output is validated, matched only against the catalog, and limited to the bound draft. Voice can never submit, approve or finalize.

The **demo parser** (`lib/domain/voice-parser.ts`):
- Splits clauses on punctuation and joiners (`aur`, `and`, `phir`), and handles `ek aur` (one more).
- Parses Hindi/English/Devanagari numbers (`aadha`, `paav`, `sawa`, `dedh`, `dhai`, `saadhe`, `do sau`), units and pack-size phrases (`70 gram wali`).
- Handles price phrases: `X rupaye kilo` is a unit rate, `X rupaye ka` a line total, `X rupaye wala` a variant hint.
- Handles corrections (`nahi …`, `actually …`, `… kar do`), removal (`hata do`, `nahi chahiye`), undo and the total query.
- Emits the same action schema the LLM uses.

**Catalog matching** (`lib/domain/catalog-match.ts`):
- Tries, in order: exact name → alias → phonetic key (aa/a, ee/i, w/v, kh/k, Devanagari) → all tokens → fuzzy edit distance.
- Then narrows by pack size, price and variant words; ambiguity yields candidate products.

## 8. Offline

- IndexedDB (`lib/client/local-store.ts`) holds the current draft pointer, a draft snapshot, the queue of pending actions (with stable action IDs and line IDs derived from them), the pending send (stable submission ID) and the catalog cache. All keys are prefixed by `uid:storeId`.
- Offline edits and typed commands run through the same engine locally.
- On `online`, foreground or reload the queue is replayed (the server deduplicates by action ID), then the send is retried with the same submission ID.
- The UI shows *Saved on this device*, *Waiting to sync* and *Sent* (only after the server acknowledges).
- No tokens, audio or customer details are stored locally. Voice, review and finalize require connectivity.

## 9. Security and privacy controls

- Server-side zod validation and a 64 KB body cap on every route.
- Fixed-window rate limits per user/IP and route, plus invitation guessing limits and voice limits (daily per store, one live session, max duration, and a hang-up after user silence enforced by the Bolna agent).
- `proxy.ts` sets the CSP (connect sources depend on the mode), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, a `Permissions-Policy` that allows only the mic for self, and COOP.
- Logs carry the request ID, route with IDs collapsed, status, error code and duration; never bodies, tokens, transcripts or receipts.
- Audit entries are written in the same transactions as the sensitive actions.
- Secrets are runtime-only. `.env`, keys and service-account files are git- and docker-ignored.

## 10. Deployment

- `Dockerfile`: multi-stage (`npm ci` → `next build` standalone → non-root runtime with a `/api/health` healthcheck). No build arguments or baked configuration.
- `docker/emulator.Dockerfile`: Node 22 + Java 21 + `firebase-tools` 15.37 with the Firestore emulator and UI pre-downloaded. Data persists in a volume via export-on-exit and import-if-present. Compose sends SIGINT for a clean export.
- `docker-compose.yml` (demo, default, no `.env` needed) and `docker-compose.live.yml` (live, requires `.env`).
- The demo seed runs from `instrumentation.ts` in the background with retries. It is idempotent (deterministic IDs and a `_meta/demoSeed` marker). `/api/health` is `ok` only once the seed is ready.
- Hosted deployment (done 29–30 Nov 2026): Vercel runs the Next.js server at https://bolocart.vercel.app (Node 22, region `bom1`, `NODE_OPTIONS=--experimental-require-module` for `firebase-admin`'s ESM-only `jose`). Firebase Auth and Firestore stay on Firebase. Secrets are Vercel *sensitive* environment variables. The domain is a Firebase authorized domain, and Bolna's tools point at it. See README → Hosted deployment.

## 11. Verification status

| Check | Command | Result (29 Nov 2026) |
| --- | --- | --- |
| Lint and types | `npm run lint && npm run typecheck` | Pass |
| Unit (domain) | `npm test` | 44 / 44 pass |
| Integration (emulators) | `npm run test:integration` | Integration 11 / 11 and security 29 / 29 pass (authz 10, voice tools 9, Firestore rules 10) |
| E2E (Playwright, two browser contexts) | `E2E_BASE_URL=… npm run test:e2e` | 3 / 3 pass against the Docker stack |
| Fresh clone | `git clone` → `docker compose up --build` with no `.env` | Healthy in ~30 s with a warm cache. E2E and API smoke pass. A stop/start keeps the data; the seed is not duplicated. |
| Live stack (`docker-compose.live.yml`) against a real Firebase project and Bolna agent | Manual, 29 Nov 2026 | Health `ok` in live mode. Rules and indexes deployed. Google sign-in, store creation and real spoken Bolna calls writing items to drafts all worked. Live finalize and multi-item dictation at `endpointing: 1300` not yet confirmed (see [limitations](docs/limitations.md)) |
| Real phones | — | **Not run** |

## 12. Edge-case traceability (README / PRD §23)

| Situation | Where handled | Proof |
| --- | --- | --- |
| Two helpers at once | Client-generated order IDs, per-order documents, `orderNumber` in a transaction | E2E and integration |
| Owner busy / reconnects | Persistent `PENDING_REVIEW` queue via listener | E2E |
| Helper's wrong price | `propose_rate` → `override.PENDING`; finalize blocked until the owner approves or rejects; master price unchanged | Integration |
| Double send / lost acknowledgement | `submissionId` idempotency, offline retry with the same ID | API smoke and integration |
| Customer cancels | `cancel` → no invoice, no movements | Integration |
| Helper revoked | Membership re-checked per request; listener clears local data; voice sessions revoked | Security tests |
| Owner alone | **New voice bill** → own draft → review → finalize | UI |
| Connectivity drops | IndexedDB queue, local engine, replay with stable IDs | Implemented (manual check) |
| “Maggi 0.5 kg” / “two 70 g packs” | Implied pack size, `UNIT_INCOMPATIBLE` with candidates / count × SKU | Unit |
| “One kilo atta … actually half” | Correction folds into the same line | Unit |
| “Dal 200 kg” | Kept exactly, `unusualQuantity` must be confirmed before billing | Unit and integration |
| Mic denied / timeout | VoicePanel states, typed and manual fallback; draft kept | UI |
| Two orders for the last stock | Transaction re-reads stock; one wins, the other gets `INSUFFICIENT_STOCK` | Integration |
| Finalize double tap / share fails | Idempotency key and order-ID invoice; receipt reopenable, share retryable | Integration and UI |
| Price or stock changes during review | `priceVersion` check → `STALE_PRICE`; shortage flags | Integration |
| Cross-store ID guessing | Store derived from membership; 404 | Security tests |
| Invalid AI output / prompt injection / duplicate callbacks | zod, catalog-only resolution, owner actions stripped, 3 s duplicate guard | Security tests |
