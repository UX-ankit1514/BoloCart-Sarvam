# BoloCart architecture (as implemented)

**Status:** implemented MVP, 29–30 November 2026; direct Sarvam voice and phone UI refresh, 25 December 2026 · **Source of truth for behavior:** [BoloCart.prd](BoloCart.prd) · **Design system:** [DESIGN.md](DESIGN.md) · **Voice:** [docs/voice-agent.md](docs/voice-agent.md) · **Limits:** [docs/limitations.md](docs/limitations.md)

This document replaces the earlier review draft (kept in git history). Where the earlier README/architecture drafts and the PRD disagreed, the PRD won. The decisions are recorded in §2.

## 1. System overview

One mobile-first Next.js application serves both roles. It sits on Firebase Auth and Cloud Firestore (or their local emulators in demo mode), plus optional voice through three direct Sarvam APIs.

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
  API -->|"recording"| STT["Saaras v4"]
  API -->|"transcript, product names"| LLM["Sarvam 105B"]
  API -->|"validated reply"| TTS["Bulbul v4 Flash"]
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
| Voice | PRD §16.3 alternative, approved for this build on 25 December 2026: recording → Sarvam speech to text → Sarvam 105B with structured output → BoloCart → Sarvam speech. The model returns proposals; the server checks them and edits only the speaker's own draft. Replaces the Bolna agent (commit `5d81989`). |
| UI | Structure from the product owner's wireframes (owner home, team); visual skin from DESIGN.md (light theme). |

## 3. Code layout and boundaries

| Path | Responsibility | Rules |
| --- | --- | --- |
| `lib/domain/*` | Types, money, units, pricing/tax, text normalization (Devanagari transliteration and phonetic keys), catalog matching, the **action engine**, order state machine, typed-command parser, voice interpretation checks, replies, languages, demo catalog, practice order | Pure TypeScript with no I/O, shared by server, browser (offline) and tests |
| `lib/validation/schemas.ts` | zod schemas for every request and every action | All external input, including AI output, goes through them |
| `lib/server/*` | Config, Admin SDK, auth (`requireMember`), `route()` wrapper (request ID, 64 KB cap, zod, rate limit, error mapping, redacted logs), services, Sarvam clients, demo seed | Server only. Every service authorizes explicitly. |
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
| `voiceSessions/{turnId}` | One voice turn: `uid`, `storeId`, `target`/`targetId`, `baseRevision`, `status` (`ACTIVE`/`ENDED`/`REVOKED`), `expiresAt`, `seconds`, `outcome` or `failure`, `speechRequests`. Backend only; no audio or transcript. Records from the Bolna version (`tokenHash`, `runId`) are left as they are and ignored. |

The indexes are in `firestore.indexes.json`: the queue, helper history, bills by day, movements by product and voice sessions.

**Order line:** keeps what was spoken or typed (`query`, `spokenQuantity`, `spokenUnit`) separately from the resolved SKU and base quantity. It also carries the catalog rate and price version at the time it was added, an optional price `override` bound to the line revision, `unresolved` (reason and candidate products) and `unusualQuantity` (needs acknowledgement).

## 5. Core flows

1. **Draft.** The client generates the order ID. `POST /api/orders` is idempotent and allocates `orderNumber` inside a transaction.
2. **Edit.** `PATCH /api/orders/[id]` carries `{actionId, expectedRevision?, actions[]}`. The service loads the catalog (5 s cache, outside the transaction), then in a transaction re-checks visibility, edit permission and revision, skips already-applied action IDs, runs the engine, writes the items, history and summary, and bumps the revision when something changed. Typed and demo voice (`/api/voice/transcript`) and Sarvam turns (`/api/voice/turn`) call the same service. The result lists what changed per line, computed from the state before and after.
3. **Send.** `POST …/submit {submissionId, expectedRevision}` runs one transaction: an idempotency record for `submit_{submissionId}`, then `DRAFT|RETURNED → PENDING_REVIEW`. A replay returns the original acknowledgement even after later owner edits; the same submission ID on another order returns `IDEMPOTENCY_MISMATCH`.
4. **Queue.** The owner's Firestore listener (`status == PENDING_REVIEW` ordered by `submittedAt`) shows orders without polling and survives reloads. An in-app toast and bell flag new arrivals. With two or more orders waiting, `PendingQueue` (`components/owner/pending-queue.tsx`, used by Home and Orders → Pending) filters that same list in memory with `lib/domain/queue-search.ts`: no extra read, listener or API. An order number must match whole; names match on any part. The toast watches the unfiltered list. The search text lives only in the component, so leaving the screen or emptying the queue drops it.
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
- **Sarvam voice:** `POST /api/voice/turn` claims the turn id, calls Saaras, re-checks, calls 105B, then commits the draft edit and the turn's outcome in one transaction (`DraftBinding` in `services/common.ts`). Provider calls stay outside transactions.
- **Demo voice:** browser Web Speech → rule-based parser.

Everything is validated, matched only against the catalog and limited to the speaker's own draft. Voice can never submit, approve, finalize or confirm stock.

The **rule-based parser** (`lib/domain/voice-parser.ts`), used for typing, demo voice and recovery when 105B is unavailable:
- Splits clauses on punctuation and joiners (`aur`, `and`, `phir`), and handles `ek aur` (one more).
- Parses Hindi/English/Devanagari numbers (`aadha`, `paav`, `sawa`, `dedh`, `dhai`, `saadhe`, `do sau`), units and pack-size phrases (`70 gram wali`).
- Handles price phrases: `X rupaye kilo` is a unit rate, `X rupaye ka` a line total, `X rupaye wala` a variant hint.
- Handles corrections (`nahi …`, `actually …`, `… kar do`), removal (`hata do`, `nahi chahiye`), undo and the total query.
- Emits the same `OrderAction`s as every other path.

**Practice order** (`lib/domain/practice-order.ts`, `components/billing/practice-order.tsx`): this parser and the action engine on the constant demo catalog, held in React state. It calls no API, IndexedDB store, listener or microphone, so there is nothing to send, sync or clean up afterwards. The server decides who gets it: `getPublicConfig().practice` is true only for `APP_MODE=demo` with the browser voice and no configuration error. The entry link reads that value, and both pages (`/helper/practice`, `/owner/orders/practice`) check it again per request and answer `notFound()` otherwise. The role guard applies as on any page.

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

- Server-side zod validation and a body cap on every route (64 KB; about 1 MB for a voice turn), enforced while reading.
- Fixed-window rate limits per user/IP and route, plus invitation guessing limits and voice limits (per person and store: per minute, per day and at once; recording length measured on the server).
- `proxy.ts` sets the CSP (connect sources depend on the mode), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, a `Permissions-Policy` that allows only the mic for self, and COOP.
- Logs carry the request ID, route with IDs collapsed, status, error code and duration; never bodies, tokens, transcripts or receipts.
- Audit entries are written in the same transactions as the sensitive actions.
- Secrets are runtime-only. `.env`, keys and service-account files are git- and docker-ignored.

## 10. Deployment

- `Dockerfile`: multi-stage (`npm ci` → `next build` standalone → non-root runtime with a `/api/health` healthcheck). No build arguments or baked configuration.
- `docker/emulator.Dockerfile`: Node 22 + Java 21 + `firebase-tools` 15.37 with the Firestore emulator and UI pre-downloaded. Data persists in a volume via export-on-exit and import-if-present. Compose sends SIGINT for a clean export.
- `docker-compose.yml` (demo, default, no `.env` needed) and `docker-compose.live.yml` (live, requires `.env`).
- The demo seed runs from `instrumentation.ts` in the background with retries. It is idempotent (deterministic IDs and a `_meta/demoSeed` marker). `/api/health` is `ok` only once the seed is ready.
- Hosted deployment (done 29–30 Nov 2026): Vercel runs the Next.js server at https://bolocart.vercel.app (Node 22, region `bom1`, `NODE_OPTIONS=--experimental-require-module` for `firebase-admin`'s ESM-only `jose`). Firebase Auth and Firestore stay on Firebase. Secrets are Vercel *sensitive* environment variables. The domain is a Firebase authorized domain. That deployment runs the November version; this build has not been deployed. See README → Hosted deployment.

## 11. Verification status

| Check | Command | Result (29 Dec 2026, fresh clone, macOS, Node 22, Chromium) |
| --- | --- | --- |
| Lint and types | `npm run lint`, `npm run typecheck` | Pass. Lint now skips the untracked `video/` and `portfolio-video/` folders; before, 8 errors came from a minified script there. |
| Unit | `npm test` | 178 / 178 pass |
| Integration and security (emulators) | `npm run test:integration` | 56 / 56 pass |
| Production build | `npm run build` | Pass |
| Browser, two signed-in phones, scripted Sarvam answers, plus a no-key app for the practice order | `E2E_BASE_URL=… E2E_NO_KEY_URL=… npm run test:e2e` | 39 / 39 pass, split over three isolated demo stacks. The cancel test that failed under load until 28 December exposed a real gap: a Cancel could overtake its own recording. That is fixed and has its own API and browser tests. Several tests wait on real audio time, so a sleeping laptop fails them. |
| Live Sarvam, synthetic speech | `npm run voice:check` and one run through the app | 25 Dec 2026: 48/48 turns, 18/18 edge cases, full scenario. Not repeated since. See [voice-agent.md §6](docs/voice-agent.md#6-what-was-verified). |
| Docker | `docker compose up --build` | **Not run** for this build (no Docker daemon available). Last verified 29 Nov 2026. |
| Live Firebase project, hosted deployment | — | **Not run** for this build |
| Real phones, real speakers, iOS Safari | — | **Not run** |

## 12. Edge-case traceability (README / PRD §23)

| Situation | Where handled | Proof |
| --- | --- | --- |
| Two helpers at once | Client-generated order IDs, per-order documents, `orderNumber` in a transaction | E2E and integration |
| Owner busy / reconnects | Persistent `PENDING_REVIEW` queue via listener | E2E |
| Finding one order in a rush | In-memory search by helper or whole order number; total and shown counts; hidden arrivals still announced; “no match” differs from an empty queue | E2E, unit and rules tests |
| Helper's wrong price | `propose_rate` → `override.PENDING`; finalize blocked until the owner approves or rejects; master price unchanged | Integration |
| Double send / lost acknowledgement | `submissionId` idempotency, offline retry with the same ID | API smoke and integration |
| Customer cancels | `cancel` → no invoice, no movements | Integration |
| Helper revoked | Membership re-checked per request; listener clears local data; voice sessions revoked | Security tests |
| Owner alone | **New voice bill** → own draft → review → finalize | E2E and integration |
| Connectivity drops | IndexedDB queue, local engine, replay with stable IDs; a voice turn is looked up by id before it is sent again | E2E |
| “Maggi 0.5 kg” / “two 70 g packs” | Implied pack size, `UNIT_INCOMPATIBLE` with candidates / count × SKU | Unit |
| “One kilo atta … actually half” | Correction folds into the same line | Unit |
| “Dal 200 kg” | Kept exactly, `unusualQuantity` must be confirmed before billing | Unit and integration |
| Mic denied / timeout / clipped speech | Message with a way forward beside it; recording kept for one more try; unfinished item held back; draft kept | E2E, integration and unit |
| Practice in the no-key demo | In-memory cart on its own page, gated on the server; no send, bill or storage path | E2E compares all emulator documents and the phone's storage before and after; unit |
| Cancel while a recording is still uploading | The cancel closes the turn id, so the recording is refused on arrival, before any paid call | E2E and integration |
| Mic silent, faint or blocked before an order | Optional check in the voice settings, on the phone only: nothing sent, no audio kept, microphone released on close | E2E and unit |
| Two orders for the last stock | Transaction re-reads stock; one wins, the other gets `INSUFFICIENT_STOCK` | Integration |
| Finalize double tap / share fails | Idempotency key and order-ID invoice; receipt reopenable, share retryable | Integration and UI |
| Price or stock changes during review | `priceVersion` check → `STALE_PRICE`; shortage flags | Integration |
| Cross-store ID guessing | Store derived from membership; 404 | Security tests |
| Invalid AI output / prompt injection / repeated or late voice results | Strict schema, checks against the transcript, catalog-only products, no send/approve/finalize actions, turn id and revision | Unit and integration |
