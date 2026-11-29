# BoloCart Architecture

**Status:** Review draft · 29 November 2026  
**Project:** Wispr × Scaler Hackathon  
**Review gate:** Reconcile this draft with the complete PRD and any existing database specification before approving technical decisions or starting implementation.

## 1. Source coverage and decision status

| Source | Review status |
| --- | --- |
| [BoloCart README](https://chatgpt.com/library?file_id=libfile_c5419cb412108191b39d3f3388f7fe00&account_id=personal) | Read in full. Its workflows, constraints and 14 edge cases form the traceability baseline in §16. The README describes an intended MVP. |
| [Bolna AI for Kirana Voice Ordering](https://chatgpt.com/library?file_id=libfile_41cf2768fbac8191aae996b75f579c9d&account_id=personal) | Read in full. Used for voice feasibility, provider alternatives and pilot design. |
| BoloCart PRD | The prior Main conversation references a complete PRD. Its full text was unavailable for this review. The known requirements for separate billing sessions and owner approval of incorrect helper pricing are included. Full PRD coverage is unverified. |
| Database documentation and codebase | No separate database specification, repository or running build was available. The folder structure, collection paths and API contracts below are proposals. |

| Status | What it means here |
| --- | --- |
| **Confirmed in available sources** | One mobile-first web app for owner and helper. Voice or manual entry produces a reviewed cart. Helper handoff requires an explicit action. The owner controls billing, pricing approval and inventory. Finalization saves one bill and deducts stock together. WhatsApp sharing starts from the saved bill. Firebase Auth and Firestore are the documented identity and database choices. Bolna is the documented plan for in-app voice. Docker Compose is in the demo setup. |
| **Recommended for review** | One Next.js and TypeScript app with Node.js route handlers, server-owned writes, a bounded Firestore owner queue, local draft recovery, and a single deployed voice path. Unless identified as confirmed or open, the designs below are recommendations. |
| **Unresolved** | Full PRD and schema alignment, sign-in and invite details, exact voice models and callback contract, store pilot retention, commercial billing policy, hosting and hackathon submission details. See §17. |

## 2. System overview

A helper speaks or enters an order, checks the editable cart and taps **Send to Owner**. The owner retrieves the order from a durable review queue, resolves discrepancies and finalizes it. An owner working alone uses the same cart and billing workflow from the owner view. Each cart has its own order ID, even when several helpers work at once.

The recommended deployment is one web application, Firebase Auth and Firestore, and the configured voice provider. Billing, catalog matching and inventory are server modules in the same application. WhatsApp is an explicit device share action. The documented MVP scope excludes online payments, delivery, customer accounts, automated WhatsApp messaging and statutory e-invoicing.

```mermaid
flowchart TD
    H["Helper browser and local drafts"]
    O["Owner browser"]
    A["Next.js web app and Node.js API"]
    F["Firebase Auth"]
    D["Cloud Firestore"]
    V["Bolna voice agent"]
    W["Device share sheet"]

    H -->|Draft and send| A
    O -->|Review and finalize| A
    H -->|Sign in| F
    O -->|Sign in| F
    A -->|Verify identity| F
    A -->|Authorized reads and transactions| D
    D -->|Rule-scoped pending order updates| O
    A -->|Mint short-lived call session| V
    H <-->|Voice media| V
    O <-->|Voice media for solo orders| V
    V -->|Authenticated draft proposals| A
    O -->|Share saved bill| W
```

## 3. Technology stack

| Layer | Status | Choice and rationale |
| --- | --- | --- |
| Web interface | Recommended | Next.js App Router, React and TypeScript. One responsive codebase for both roles, shared cart components and typed application contracts. |
| Application API | Recommended | Node.js route handlers in the same app. Domain modules own pricing, matching and transitions. Firebase Admin is restricted to server modules. |
| Identity and storage | Documented choice | Firebase Auth identifies users. Firestore stores memberships, catalog, order state, immutable bill snapshots and stock movements. Transactions protect bill and inventory consistency. |
| Owner queue | Recommended | One visible, store-scoped Firestore listener and paginated server reads. Its initial query also restores the queue after refresh. |
| Device recovery | Recommended | IndexedDB for saved carts, a small recent catalog cache and pending sends. React owns the active editing state. |
| In-app voice | Documented plan | Bolna Web Call SDK with a configured agent. Sarvam is preferred for transcription during the pilot. The LLM, TTS voice and delivery mode remain open. |
| Demo and hosting | Compose documented, hosted target open | Docker Compose for reproducibility. Deploy the app over HTTPS on one Node-capable host close to Firestore. See §15. |

Next.js supports route handlers and Node or Docker hosting. Firebase server clients use IAM and bypass Firestore Security Rules, so each server operation needs explicit authorization. [Next.js route handlers](https://nextjs.org/docs/app/getting-started/route-handlers) · [Next.js deployment](https://nextjs.org/docs/app/getting-started/deploying) · [Firestore server clients](https://firebase.google.com/docs/firestore/client/libraries)

## 4. Frontend, backend and proposed folder structure

### Frontend

| Screen | Responsibility |
| --- | --- |
| Sign-in and store selection | Restore identity, load active memberships, create a store as its first owner or redeem a helper invitation. Clear the previous store's state and subscriptions on switch. |
| Helper order | Start a cart, capture speech or enter items manually, review the transcript and proposed lines, resolve variants and quantities, flag price requests, and explicitly send. Show pending sync, acknowledgement or an actionable failure. |
| Owner queue and order review | Show pending orders with age and review flags. Open a cart, correct lines, inspect proposed prices, approve overrides, cancel or finalize. Provide a **New order** path for solo operation. |
| Owner catalog, team and history | Maintain products and aliases, record stock adjustments, invite or revoke helpers, find finalized bills and retry sharing. |

Keep microphone, share sheet, Firestore listener and IndexedDB behind client components. Keep Firebase Admin, provider credentials and pricing logic in server modules. Use large touch targets and text labels on the mic, send and finalize controls. Expose progress and errors in text, including in a live region for asynchronous updates.

### Backend

Route handlers verify identity, authorize the requested store operation, validate payload shape and call the relevant domain module. Orders owns lifecycle and handoff. Catalog owns SKU resolution and units. Billing owns calculations and finalization. Inventory owns stock and movement records. Voice owns provider sessions and normalized proposal results. Voice adapters and share actions run outside database transactions.

```text
ARCHITECTURE.md
README.md
app/
  (auth)/                    Sign-in and store selection
  (store)/stores/[storeId]/
    helper/                  Draft and handoff
    owner/                   Queue, review, catalog, team and sales
  api/v1/                    User routes and provider callbacks
components/                  Shared cart, voice, status and receipt UI
lib/
  contracts/                 Request, response and proposal schemas
  client/                    Firebase web SDK, local drafts and voice SDK
  server/
    auth/                    Identity, store membership and invites
    catalog/                 Aliases, variants and units
    orders/                  Draft versions, handoff and cancellation
    billing/                 Review pricing and finalization
    inventory/               Stock adjustments and movements
    voice/                   Provider adapter and session validation
    firebase/                Admin SDK configuration and data access
docs/                        PRD, database notes and demo instructions
tests/                       Domain, rules, integration and browser tests
firebase.json
firestore.rules
firestore.indexes.json
.env.example
Dockerfile
compose.yaml
```

## 5. Component communication and data flow

1. **Start a cart.** Generate a random order ID on the device. Manual entry can begin immediately on an already loaded screen. Create or sync the server draft when needed for voice or for sending. Each customer's cart keeps its own ID, line IDs and version.
2. **Capture and review.** A microphone tap requests a session scoped to the actor and draft. Bolna sends a proposal to the server. After speech stops, the browser uses bounded polling to fetch the session result, shows the transcript and applies changes only to the applicable draft version. Offer manual entry while waiting. Manual item entry uses the same validation and pricing rules. Accepting voice results remains a draft edit.
3. **Hand off.** On **Send to Owner**, freeze the reviewed payload and persist its send ID locally before the request. The server validates membership, ownership and version, saves the submitted snapshot and changes the state to `pending_review` atomically. The helper sees **Sent** after an authenticated server acknowledgement or reconciliation of the same send.
4. **Review.** The owner listener receives the committed pending order. Opening review fetches current product prices and availability. Owner edits carry the order version. An owner working alone can review and finalize their own draft without sending it through the queue.
5. **Finalize and share.** A server transaction commits the bill, movements, stock totals and order state together. The owner opens the saved receipt and uses a separate **Share** button. Sales history reads persisted bills even if sharing is cancelled or fails.

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> PendingReview: Helper sends
    PendingReview --> Finalized: Owner finalizes
    Draft --> Finalized: Owner reviews own draft and finalizes
    Draft --> Cancelled: Authorized cancellation
    PendingReview --> Cancelled: Owner cancels
    Finalized --> [*]
    Cancelled --> [*]
```

**Saved on this device**, **Waiting to sync**, **Sent**, and voice processing are separate UI states. Only the server can advance a persisted order into pending review, finalized or cancelled. The pending queue survives a closed tab or lost owner connection. Pending orders do not reserve stock.

## 6. Database architecture and relationships

Use store-scoped collection paths. A user can belong to more than one store. Each membership refers to one Firebase Auth UID. Persist a bounded array of lines on the order and on its bill so each reads as one document. One order has at most one bill. Each bill has one stock movement per distinct SKU sold. Stock adjustments have their own movement records.

| Document path | Main fields and invariants |
| --- | --- |
| `stores/{storeId}` | Display name, currency INR, timezone, creator and timestamps. Create the store and its first owner membership atomically. |
| `stores/{storeId}/members/{uid}` | UID, role, active or revoked status, membership revision and timestamps. Use a member lookup by UID for store selection. Retain revoked records to preserve attribution. |
| `stores/{storeId}/invites/{inviteId}` | Owner-created, one-use, expiring helper invite. Store a token digest and redemption metadata. Redemption and membership creation happen together. |
| `stores/{storeId}/products/{skuId}` | Name, normalized aliases, variant and pack size, sell unit, stock unit, price per basis quantity in paise, stock on hand, price and stock revisions, active flag. Archive products referenced by order history. |
| `stores/{storeId}/orders/{orderId}` | Creator UID, lifecycle state, version, stable line IDs, quantities, resolution flags, price requests and approvals, timestamps, original send ID and payload fingerprint, bill reference when finalized. |
| `stores/{storeId}/bills/{orderId}` | Deterministic bill ID, display bill number, confirmed line and price snapshots, total in paise, owner UID and finalization time. Sales history reads these immutable snapshots. |
| `stores/{storeId}/stockMovements/{movementId}` | SKU, signed base-unit delta, type, actor, timestamp and bill or adjustment reference. Sales use a deterministic ID derived from order and SKU. Stock counts and their movements change in the same transaction. |
| `stores/{storeId}/voiceSessions/{sessionId}` | Draft, actor, membership revision, provider correlation, expiration, allowed proposal type and result status. Keep only a short-lived transcript or proposal needed for review. Enforce expiry at access time and configure cleanup. |

The order line keeps spoken or typed item intent separate from the resolved SKU, units, base quantity and any pack size. An unresolved line carries its reason and no billable price. Approval records bind the owner, approved price and line revision. A change to the approved SKU, quantity or pricing context invalidates the affected approval.

Index the store queue on status and submitted time, with a stable document ID tie-breaker. Index store discovery by membership UID and sales by finalization time or stock movements by SKU and time as the queries require. Use cursors for older records. Display the store's local date while persisting server timestamps. Keep a schema version or explicit migration path before changing stored line shapes.

### Units, prices and finalization

- Store money in integer paise. Count retail packs and discrete items as integers. For loose or liquid goods, convert to integer base units such as grams or millilitres. Verify that the quoted SKU supports the unit and basis quantity. Recommended MVP rounding is half-up to the nearest paise per line using integer or exact decimal arithmetic, pending confirmation in §17.
- Price per line is the accepted quantity multiplied by catalog or owner-approved price per pricing basis, then rounded. Sum rounded lines for the bill total. Check amounts, counts, numeric bounds and unit conversions server-side. The bill preserves the exact display and pricing inputs used.
- The owner reviews a server-produced quote bound to the order version, line prices and relevant stock and price revisions. At finalization, recheck the current membership and order state, load the bill ID and all impacted products, then validate the quote and aggregate stock by SKU. Return a fresh review when stock or pricing changed. Show a shortage if aggregate stock is insufficient.
- Commit one bill, stock changes, movement records and the final order state in one transaction. On replay, return the saved result for the same authorized order. On concurrent review or cancellation, one valid transition wins. Re-read after a conflict. Keep transaction retries free of provider calls, receipt sharing and other external effects. Keep cancellations terminal and inventory unchanged.

Cloud Firestore transactions provide atomic writes and can rerun when documents read by a transaction change. Keep all document reads before writes and use the server SDK for billing. [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions) · [Transaction contention](https://firebase.google.com/docs/firestore/transaction-data-contention?hl=en)

## 7. Authentication and role-based permissions

Send a Firebase Auth ID token over HTTPS to the app API. Verify it on the server, resolve the UID and check current store membership. Role is a property of the membership, so a valid token alone grants no store access. Authorize membership and order state inside any transaction that makes a protected change. Client-side route guards guide navigation. Firestore rules deny browser writes and allow the owner queue read only for active owners of that store. Scope all other application data reads through the API unless a browser read is approved and covered by rules tests. [Firebase ID token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) · [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/rules-conditions)

| Capability | Active helper | Active owner |
| --- | --- | --- |
| Read active catalog and create drafts | Own store | Own store |
| Edit and speak into a draft | Own draft while editable | Own draft, plus manual corrections during pending review |
| Send for owner review | Own draft | Solo path proceeds through owner review |
| Cancel | Own unsent draft | Own draft or any pending order in store |
| Review pending queue and approve price overrides | — | Own store |
| Finalize, view history and share bills | — | Own store |
| Maintain catalog, adjust stock, invite or revoke helpers | — | Own store |

A helper can reconcile their own previously sent order using a limited handoff receipt. After revocation, protected reads, writes, new voice sessions and queued sends fail on the next server check. Do not cache store membership for authorization. Voice callbacks recheck the original actor's membership and session revision before saving results. On foreground, reconnect and permission denial, recheck access, clear inaccessible UI data and stop sync for that store. A device that is offline can still hold previously saved local data until it reconnects or the user clears it.

## 8. API design

Proposed JSON API prefix: `/api/v1`. Scope request IDs and idempotency to authenticated store operations. Derive actor, role, prices, stock writes and provider permissions on the server.

| Method and path | Actor | Contract |
| --- | --- | --- |
| `GET /me/stores`, `POST /stores` | Signed-in user | List active memberships or create a store and its first owner membership. |
| `POST /stores/{storeId}/invites`, `POST /invites/redeem`, `DELETE /stores/{storeId}/members/{uid}` | Owner for invite and revoke, signed-in user for redeem | Create expiring helper access, redeem once or revoke the specified helper. |
| `GET /stores/{storeId}/products`, `POST /stores/{storeId}/products`, `PATCH /stores/{storeId}/products/{skuId}` | Member for active catalog, owner for changes | Search/page the catalog or update product and price. Stock writes use adjustments. |
| `POST /stores/{storeId}/products/{skuId}/adjustments` | Owner | Record a signed stock adjustment with reason and idempotency key. Save the new balance and movement together. Reject an adjustment that would take stock below zero. |
| `PUT /stores/{storeId}/orders/{orderId}` | Member with edit permission | Create pre-send draft or update an authorized editable order using expected version. Accept normalized inputs and optional helper price requests or explicit owner approval. |
| `GET /stores/{storeId}/orders/{orderId}`, `GET /stores/{storeId}/orders?status=pending_review` | Scoped by role | Fetch order or limited handoff receipt. Owner queue list supports pagination and reconnect recovery. |
| `POST /stores/{storeId}/orders/{orderId}/send` | Helper creator | Accept an expected version, reviewed snapshot and stable send ID. Support atomic creation and send for a local-only draft. Return the persisted order ID and state. |
| `GET /stores/{storeId}/orders/{orderId}/review` | Owner | Return priced review, flags, stock and quote revision. |
| `POST /stores/{storeId}/orders/{orderId}/finalize`, `POST /stores/{storeId}/orders/{orderId}/cancel` | Owner for finalization, authorized actor for cancellation | Require expected version, and reviewed quote on finalize. Return the saved bill or cancellation state. |
| `POST /stores/{storeId}/orders/{orderId}/voice-sessions`, `GET /stores/{storeId}/orders/{orderId}/voice-sessions/{sessionId}` | Active draft editor | Mint short-lived SDK credentials and return session status or a scoped proposal for review. |
| `POST /providers/bolna/proposals` | Authenticated provider | Validate origin credentials and session binding, deduplicate events and save only candidate draft changes. |
| `GET /stores/{storeId}/bills`, `GET /stores/{storeId}/bills/{billId}` | Owner | Return cursor-paginated sales and finalized receipt data. |

Respond with stable error codes, a safe message, request ID and field details where appropriate. Typical mappings are `401` unauthenticated, `403` missing active role, `404` unknown or out-of-scope resource, `409` stale version, changed quote, stock shortage or conflicting state, `422` invalid fields, `429` rate limit and `503` temporary unavailability. Avoid exposing provider response bodies. Session minting is the one contract that returns the SDK's required ephemeral credentials, with caching disabled.

Replay of a committed send with the same actor, store, order and send ID returns the original acknowledgement even after the owner changes the order. Reusing the send ID for a changed payload produces a conflict. Reconcile uncertain sends before making another attempt with edited content. Finalize retries use the order ID as the business operation key and return the first persisted bill. Validate authorization before returning replay results.

## 9. AI and third-party integrations

| Path | Role in the MVP |
| --- | --- |
| Bolna Web Call SDK | Planned browser microphone path. Server mints a single-use session using its key and sends ephemeral credentials to the browser. Configure Sarvam for Hindi/Hinglish transcription in the pilot. Test one vetted model for item extraction and enable spoken clarification only if it meets latency and accuracy needs. |
| Direct Sarvam and Claude API | Documented alternative if the pilot favors tap, dictate, stop and review. Send a short audio clip to Sarvam, then pass the transcript to one schema-constrained Claude request. Use the same validation and review screens. Verify billing and credits in the Claude API organization before selection. |
| Wispr Flow | Can enter transcript text into a focused input on a supported device. Provide a standard editable text input. Parse on explicit action only if the chosen path includes a text parser. Manual item entry works without a parser. Verify the exact integration expected by the hackathon. |
| WhatsApp through the share sheet | Present formatted text from the saved bill and launch native sharing on a user tap. If the device lacks a compatible target, show copyable receipt text. The app tracks handoff initiation or cancellation and has no delivery receipt. |

Bolna documents browser session minting and custom session fetching. The agent-to-app callback contract for the selected web-call configuration is a pilot check. Direct Sarvam supports code-mixed transcription and Claude supports structured outputs. [Bolna SDK](https://github.com/bolna-ai/web-call) · [Bolna agent configuration](https://github.com/bolna-ai/skills/blob/main/create-agent/SKILL.md) · [Sarvam speech-to-text](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/overview) · [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) · [Wispr on Android](https://docs.wisprflow.ai/articles/8858845757) · [Web Share API](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share)

### Draft proposal contract

Use a bounded proposal containing operation type, spoken product name, quantity, unit, optional pack size, and a correction target or clarification reason. Preserve spoken evidence for review. Prefer exact SKU or unique normalized alias matches, then filter by size and unit. Show candidate variants on ties. For a correction, replace the targeted line only when its reference resolves uniquely. Preserve extreme quantities such as `200 kg` with a review flag and require confirmation or correction. Product names, spoken commands and model output are untrusted inputs.

Use the SDK's custom session fetch to attach authenticated app credentials. Generate the session correlation server-side and associate it with a draft, base version, actor, expiry and provider execution identifier where supported. Authenticate callbacks with the verified provider mechanism, such as a configured server-held credential, and check the session and event ID before saving a proposal. Limit the MVP to one authoritative completed result per session unless the pilot requires live incremental updates with ordered events. Either way, a callback cannot finalize bills, approve prices or mark an order sent. Stale results remain suggestions for human review and cannot overwrite a manual edit or a submitted order.

If the pilot cannot establish authenticated correlation, use a verified server-to-provider result fetch where supported, or review the direct dictation alternative. Keep manual entry available. Do not build both paid voice paths by default.

## 10. State management and offline behavior

- **Editing:** Use component state or a cart reducer for draft rows, mic state and review warnings. Store validated network responses separately from editable form data. Use an order version for optimistic concurrency and retain local changes when a server update conflicts.
- **Device persistence:** Store the editable cart and pending send metadata in IndexedDB, scoped by UID and store. Cache a minimal recent catalog for manual lookup. Treat offline prices and stock as provisional. Omit raw audio from device persistence. Clear local store data on sign-out or confirmed revocation according to the agreed policy. Handle unavailable or full storage visibly.
- **Queued send:** A saved send attempt is immutable until its outcome is known. Other local editing can continue in another draft. Retry on reconnect, foreground or explicit retry, using a fresh identity token and the original send ID. Do not depend on background sync while the browser is closed. Display local and server states distinctly.
- **Owner queue:** Subscribe only while the owner queue is active. Unsubscribe on store switch or sign-out. Re-query on permission or listener errors when appropriate. Use the bounded API query for catch-up and older pending entries. Avoid app-wide persistent caching of protected owner documents.
- **Offline boundary:** An already opened app can continue with manual entry. A cold offline launch depends on a separately approved app-shell cache. Voice, cross-device delivery, live credentials, current stock and bill finalization need connectivity.

## 11. Error handling and recovery

| Failure | Behavior |
| --- | --- |
| Microphone denied, clipped speech, weak connectivity, malformed result, provider at capacity or timeout | Keep the existing cart. Mark missing or ambiguous fields, offer a deliberate retry and provide immediate manual entry. Never apply late results to expired sessions or submitted orders. Surface a result against a changed, still-editable draft only as an explicit review option. |
| Missing SKU, variant, unit or unusual quantity | Preserve intent, offer catalog alternatives, require resolution and explicit outlier acknowledgement before billing. Proposed handoff may carry flagged lines to the owner. Confirm with the PRD. |
| Duplicate send, lost acknowledgement or draft version conflict | Retry or reconcile the original send ID. A changed version returns the current revision and preserves local edits for review. |
| Owner unavailable or temporarily disconnected | Keep the order in the durable pending queue. On reconnect or reload fetch pending orders, including older ones through pagination. |
| Price or stock changes during review | Return current quotes and flags, invalidate obsolete approvals where applicable, and ask the owner to confirm again. On shortage show each affected SKU and available balance. |
| Finalize or cancel races, transaction contention or request times out | Read current order state. Return an existing bill on a committed finalize retry. Retry bounded transient failures with the same key. Reject incompatible transitions and keep the order readable. |
| Session expired, revoked membership or wrong store | Require re-authentication for expired identity. Reject access where membership fails, stop queued sends for that store and show an actionable message. |
| Sharing unsupported, cancelled or failed | Keep the saved bill accessible. Offer copyable receipt text and share retry. |

Browser microphone access requires a secure context and permission. Invoke sharing from the receipt's explicit click so it has user activation. [Microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) · [Web Share activation](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share)

## 12. Security and privacy

- Keep Firebase Admin credentials and provider keys in server secrets. Use narrowly scoped deployment identity where available, separate development and pilot project access, and rotate secrets after exposure. Firebase public web configuration is safe to bundle. Access relies on identity, authorization and rules.
- Require TLS and keep the user API same-origin. Apply session and payload size limits, server-side request schemas and authenticated rate limits. Use high-entropy invite tokens, expiry and one-time redemption. Set a narrow browser content and microphone policy that allows only the verified integration requirements.
- Check active membership, target draft and lifecycle for every protected mutation. Restrict the voice adapter to proposing draft edits. Reject replayed or expired callback events, avoid secrets in prompts or callback URLs, and exclude full payloads from logs.
- Store cart and receipt details necessary for billing. Keep raw order audio out of BoloCart storage by default. Display a recording indicator and let users stop capture. Use short-lived transcripts for review, and approve deletion windows and provider recording/retention settings before a real-store pilot. Avoid collecting customer phone numbers for sharing. Never include receipts, audio, transcript text, invite tokens or bearer tokens in operational logs.
- Log request IDs, operation outcomes, timings and cost counters. Record structured owner actions for price approval, stock changes, and finalization in their domain records. Limit access to staging data, backups and exported logs.

## 13. Performance, API cost and scalability

| Concern | MVP control | What to measure |
| --- | --- | --- |
| Slow load on entry-level phones | Load the cart first and lazy-load voice SDK code on the ordering screen. Keep catalog results and the pending queue bounded. Page order history. | Page load and time to usable cart on the pilot phone. |
| Voice cost and delay | Meter provider sessions by user and store, cap recording duration and concurrent sessions, close on stop/timeout, deduplicate issuance by attempt and throttle upstream calls. Use one parse per accepted text or clip and bounded inputs and outputs. | Billed seconds or minimums, token counts, mint/connection failures, manual fallback rate, cost per finalized bill. |
| Firestore reads and writes | Keep one bounded owner listener, avoid full-catalog subscriptions, index queue and history, batch product reads and aggregate sale writes by SKU. | Reads and writes per finalized bill, queue size, reconnect reads, transaction retries. |
| Cost spikes | Apply configurable per-store limits and a global voice spend threshold based on conservatively estimated usage. Reserve capacity before provider minting, reconcile actual usage, and keep manual billing available when voice pauses. Configure cloud budget alerts separately. | Budget burn, rejected requests, estimated versus invoiced costs, abandoned calls. |

A useful monthly estimate is billed voice minutes × rate, plus parser input/output token costs where billed separately, plus hosting and Firestore operations. Divide by finalized bills to compare options, including abandoned sessions and retries in the numerator. Use actual billed session length and provider invoice rates from the pilot. Firestore listeners can incur document and index reads depending on query shape and reconnect behavior. [Firestore pricing](https://firebase.google.com/docs/firestore/pricing)

Keep server instances stateless. Isolate data and quota counters by store. A high-volume SKU can become a contention point because its stock document is updated by every sale. A rising transaction retry rate is the signal to revisit the stock model. A growing queue calls for more selective queries and pagination first. Add a background worker only if an approved integration needs durable processing beyond request and callback lifetimes. Keep pilot targets provisional until the Android run sets a baseline.

## 14. Testing and acceptance strategy

| Layer | Required verification before pilot |
| --- | --- |
| Domain tests | Pack count versus pack size, grams and millilitres, INR rounding, aliases, same-line corrections, ambiguous variants, outlier acknowledgement, price overrides, stale quote checks and aggregate stock per SKU. |
| Authorization and rules | Test user and role isolation, own draft edit limits, owner-only queue and billing, revoked queued writes, invite reuse, forged/late callbacks and the separation between browser rules and Admin authorization. |
| API and database integration | Use Firebase emulators for repeat sends, missing responses, stale versions, cancel/finalize race, atomic rollback and stock contention. Run contention and permission smoke tests on an isolated deployed Firebase project too. |
| Two-phone browser workflow | Helper dictates, corrects and sends. Owner receives once, reviews prices, finalizes and verifies stock and sales. Simulate offline send/reconnect, owner reload, solo manual order, microphone denial and share retry. |
| Android voice pilot | Repeat the README's 20-order fixture with two speakers in quiet and noisy conditions. Record exact-order and line accuracy, manual edits, median and p95 Stop-to-draft latency, and billed usage. Ambiguous SKUs and extreme quantities must be flagged before handoff and resolved before billing. |
| Delivery checks | Lint, typecheck, unit, rules and integration tests, production build and Compose startup. Validate HTTPS mic permissions and native sharing on the actual demo devices. |

[Firebase Emulator Suite for Security Rules](https://firebase.google.com/docs/rules/emulator-setup)

## 15. Deployment and hosting

Use one deployed application plus Firebase and the chosen hosted voice provider. The recommended hackathon route is a Node-compatible HTTPS deployment such as Vercel if its plan and regions suit the demo. The same Docker image can run on a managed container host if team hosting or regional requirements point there. Confirm the actual plan, request size, function duration and callback reachability before committing. Run server functions near Firestore. Keep browser media on the provider SDK path. [Next.js deployment](https://nextjs.org/docs/app/getting-started/deploying) · [Vercel function configuration](https://vercel.com/docs/functions/configuring-functions) · [Vercel function limits](https://vercel.com/docs/functions/limitations)

Keep development and demo environments separate. Configure Firebase Auth authorized domains, deploy Firestore rules and indexes, seed demo users and catalog, then deploy the app and register the HTTPS callback. Run the two-phone smoke test after environments and indexes are ready. Compose runs the local app reproducibly with development configuration. The README's commands are intended setup once the repository exists.

Put public Firebase web settings in `NEXT_PUBLIC_FIREBASE_*`. Prefer managed Firebase Admin credentials where available, or use the README's server-only `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`. Keep `BOLNA_API_KEY`, `BOLNA_AGENT_ID` and the configured callback credential server-side. Use `SARVAM_API_KEY` and `ANTHROPIC_API_KEY` only if the direct path is selected. Commit empty placeholders and keep real values in environment secrets. Plan rollback for app deployments, keep schema readers compatible across releases, and test data backup and restore before running with live store records.

For the hackathon, prepare the repository, README, PRD, demo URL or reproducible Compose setup, both role accounts, sample catalog and a short workflow walkthrough. Verify the round's exact submission format and required voice integration.

## 16. Requirements and edge-case traceability

This matrix covers the README and the available PRD excerpts. Add the complete PRD's requirement IDs and acceptance criteria before approving coverage.

| Available requirement | Design support | Acceptance check |
| --- | --- | --- |
| Owner and helper use one mobile-first app, with scoped access and store setup | §§4, 6–8 | Create a store, redeem a helper invitation and verify each role's visible actions. |
| Helper drafts by voice or manual input, reviews transcript and edits cart | §§4–5, 9–10 | Dictate a list, inspect intent, correct a line and send only by explicit action. |
| Owner manages team, catalog, prices, stock and sales | §§4, 6–8 | Invite/revoke, change catalog, record a stock adjustment and find the saved sale. |
| Two helpers submit simultaneously | §§5–6, 8 | Each order has its own ID and lines. Both appear independently in the queue. |
| Owner is busy or reconnects | §§5, 10–11 | Pending orders are still discoverable after reload, with pagination when needed. |
| Helper enters incorrect price | §§6–8, 11 | Catalog price is authoritative. Owner sees any proposed difference and explicitly approves a valid override or uses the catalog price. |
| Send double-tap or acknowledgement loss | §§5, 8, 10–11 | One pending order, including after a retry from the original frozen payload. |
| Customer cancels before finalization | §§5–8, 11 | Order becomes cancelled with no bill, stock deduction or sale movement. |
| Helper access is revoked | §§7, 9–11 | New voice starts and queued writes are rejected after revocation. Also test an in-flight callback. |
| Owner works alone | §§4–8 | Owner starts a manual or voice draft, reviews, and finalizes from the owner view. |
| Connectivity drops | §§5, 8, 10–11 | Draft survives offline, queued send reuses its ID, and **Sent** appears after acknowledged delivery. |
| “Maggi 0.5 kg” and “two 70 g packs” | §§6, 9 | Unclear 500 g request prompts variant selection. Two packs resolve to quantity two of the 70 g SKU. |
| “One kilo atta … actually half a kilo” | §§6, 9 | One line is updated to 500 g. Ambiguous target remains flagged. |
| “Dal 200 kg” | §§6, 9, 11 | Spoken amount is preserved and flagged for clarification or confirmation alongside the dal variant. |
| Mic denied, speech clipped or provider times out | §§9–11 | Existing lines remain, with retry and manual entry available. |
| Two orders use the same remaining stock | §§6, 11, 14 | One valid bill commits. The competing order stays editable and shows any shortage. |
| Finalize double-tapped or WhatsApp sharing fails | §§5–6, 8–9, 11 | One saved bill, one stock deduction per SKU and an independently retryable share action. |
| Price or stock changes during review | §§6, 8, 11 | Show the current values and require owner confirmation before billing. |
| Hindi and Hinglish demo, secrets and reproducible handoff | §§9, 12, 14–15 | Real Android pilot, verified environment separation, no keys in client bundles, successful two-role demo. |

## 17. Limitations, trade-offs and unresolved decisions

Fixed-size order documents simplify queues and atomic updates but require an agreed cart size. Browser-managed local storage may be cleared by the OS or user and cannot guarantee sync when the app is closed. Firestore transactions provide reliable stock deduction for the pilot, with increased contention if many orders update the same SKU. Voice accuracy varies with speakers, noise and SKUs. Manual entry and explicit review provide recovery. WhatsApp handoff depends on device support and user action. A finalized bill is immutable in this MVP design, so returns and post-sale adjustments need their own approved workflow.

| Decision | Proposed starting point or evidence required |
| --- | --- |
| PRD and database alignment | Obtain the full PRD and any database docs. Reconcile every requirement, edge case, field, retention rule and conflicting source before approval. Inspect an existing repository if supplied. |
| Sign-in and invitations | Use invited, authenticated helpers. Confirm preferred sign-in method, invite lifetime, shared-device expectations and store setup permissions. |
| Ownership and exceptions | Confirm whether flagged orders may be handed off, who may cancel sent orders, and what owners can override. Set outlier thresholds, maximum line count, and paused/offline copy. |
| Billing rules | Confirm pricing basis, rounding, bill numbering, tax/discount expectations and receipt fields. If sequential numbers are required, allocate them transactionally per store and test contention. |
| Voice integration | Confirm SDK and provider execution correlation, callback authentication, transcript availability and retention, Hindi/Hinglish results, chosen STT/LLM/TTS, latency threshold and required Wispr Flow integration. |
| Hosting and operations | Confirm host, database region, provider plans and budgets, minimum pilot targets, recovery objectives and deletion windows. |

### Future expansion

After the pilot, additions can build on the same boundaries. Language expansion starts with catalog aliases and tested speech fixtures. Receipts, sales reporting and integrations read immutable bills. Returns and stock corrections can add compensating movements linked to the original sale. An installable app shell, deeper offline support and multidevice draft editing each need an explicit sync and conflict policy. Multi-location inventory, stronger reporting, payment and tax workflows, and workers for durable external integrations should follow confirmed product needs and measured scale.

**Approval condition:** Resolve the source gaps and record decisions with the product owner before implementation. This document is a review draft.
