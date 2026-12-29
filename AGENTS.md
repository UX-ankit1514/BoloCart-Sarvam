# BoloCart AGENTS.md

**Status** · Review draft, 29 November 2026. Intended location is the repository root.  
**Scope** · Operating instructions for AI coding agents working on BoloCart, the Wispr × Scaler voice-first kirana billing MVP.

**Must** indicates a mandatory rule. **Prefer** indicates a recommendation that can yield to an established repository pattern. **Approval required** indicates an action that needs explicit human authorization before execution.

## 1. Agent role and responsibilities

**Must** · Inspect the project before editing. Deliver the smallest complete change the user authorized. Reuse existing components, services and contracts. Preserve working flows and existing records. Prioritize security, usability, maintainability and operating cost. Own verification and report the actual result.

## 2. Project context and references

A helper dictates or manually enters a cart, reviews it, and explicitly sends it to the shop owner. The owner reviews the order, approves any price override, finalizes the bill and optionally shares it through WhatsApp. The owner can also work alone. Stock changes with successful finalization. Keep the core order flow voice-first and preserve manual recovery.

| Source | Use and current status |
| --- | --- |
| [README.md](README.md) | Setup, demo accounts, features, environment variables, testing and limitations of the implemented MVP. |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Implemented design, data model (§4), flows, security, verification status and edge-case traceability. |
| [BoloCart.prd](BoloCart.prd) | Product scope and acceptance criteria (the source of truth for behavior). The data contract is in ARCHITECTURE.md §4; there is no separate database spec. |
| [DESIGN.md](DESIGN.md) · [docs/voice-agent.md](docs/voice-agent.md) · [docs/limitations.md](docs/limitations.md) | Design tokens; direct Sarvam and demo voice; known limitations and unverified paths. |
| [docs/hackathon.md](docs/hackathon.md) | What existed before 25 December 2026, what was added, demo script and open decisions. |

## 3. Instruction priorities and tool compatibility

**Must** · Follow tool and platform constraints and the user's authorized task. Apply this file and relevant scoped repository instructions. Use the approved PRD for intended behavior, approved architecture and database decisions for contracts, and current code, tests and CI for actual behavior and executable commands. Use verified provider docs for external capabilities. Surface conflicts that affect scope, security, billing or data. Keep working on independent, authorized parts while material conflicts are resolved.

Keep this root file as the shared manual for Codex, Cursor and Claude Code. Verify the agent loaded it. Where Claude Code is configured to read only `CLAUDE.md`, a project can import this manual with `@AGENTS.md` in that file. For a tool without project instruction discovery, provide this file explicitly. [Codex instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md) · [Claude Code project instructions](https://code.claude.com/docs/en/memory) · [Cursor rules](https://cursor.com/docs/rules)

## 4. Development workflow and planning

**Must** · Read applicable docs and check Git status. Inspect the relevant routes, UI, domain logic, schemas, configuration, dependencies, tests and CI. Trace the normal entry point and identify existing behavior to preserve. For nontrivial work, outline the expected behavior, impacted files, risks and checks before editing. When fixing a bug, reproduce it safely or establish a failing case, correct the root cause, and recheck the affected path. Keep unrelated refactors out of the diff.

## 5. Coding standards and naming

**Must** · Follow existing formatting, naming, types and lint conventions. Keep published route names, stored fields and enum values compatible unless a change is approved. Validate external inputs before using them. Use clear identifiers for money, units and IDs.

**Prefer** · Where the repository has no convention, use descriptive camelCase for functions and values, PascalCase for components and types, and unit-bearing names such as `totalPaise` and `quantityGrams`. Name tests for the behavior they protect.

## 6. Architecture and folder boundaries

**Must** · Follow approved decisions and verified repository structure. Check architecture §4 for the proposed layout. Keep browser concerns in UI/client modules, authorization and I/O at the server boundary, and pricing, inventory and order transitions in reusable domain logic. Keep Firebase Admin and provider credentials out of client imports. Use one owner/helper app as documented. Preserve existing project structure unless the task and approved design call for a change.

**Prefer** · Extend the current module before adding a new layer. Add infrastructure only after a concrete requirement or measured bottleneck justifies it and the relevant approval is recorded.

## 7. Frontend and design system

**Must** · Reuse approved tokens, controls and shared cart UI. Verify on a phone-sized viewport. Give mic, send and finalize controls visible text and clear status. Preserve draft contents on denial, timeout, navigation recovery and retry. Keep accessible focus handling and readable asynchronous feedback. Show **Sent** only after confirmed server handoff. Let the owner reopen a saved bill and share it again.

**Prefer** · Keep the ordering path short, use touch-friendly controls, and defer loading the voice SDK outside order entry.

## 8. Backend and API

**Must** · Validate request shape, identity, current store membership, role, resource ownership and allowed state transitions on the server. Resolve SKUs, prices and totals from authorized data. Use existing API contracts, stable errors and safe request IDs. Make send and finalize safe to retry. Reconcile an uncertain result before repeating a side effect. Keep provider calls and sharing outside transaction callbacks.

## 9. Database, migrations and integrity

**Must** · Scope documents and queries to the store. Preserve one order ID per cart and at most one bill per order. Atomically save the bill, stock balance changes, movement records and finalized status. Recheck current price and stock. A cancelled order creates no bill or deduction. Use integer paise, explicit unit conversions and pack counts. Preserve recorded bill prices after catalog changes.

**Must** · For schema changes, support existing records and coordinate rules and indexes. Test compatibility, migration and recovery against representative nonproduction data. Design retries and backfills to resume safely. State the affected environment and recovery plan before any live data change.

## 10. Authentication and role-based access

**Must** · Derive identity from a verified Firebase Auth token and permissions from current store membership. A helper edits and sends their own drafts. Owner-only paths cover queue review, price overrides, finalization, stock and member administration. Recheck active membership on reconnect, queued writes and voice callbacks. Apply the approved browser Firestore rules and enforce authorization independently on the server. Role-based UI visibility is a usability feature.

## 11. Security, privacy and secrets

**Must** · Keep service account credentials, provider API keys and callback secrets in server-side secret storage. Use placeholders in examples and separate development from live environments. Keep raw audio out of BoloCart storage under the documented default. Use approved transcript retention and minimize exposure of customer data. Keep secrets, invite tokens, audio, transcript text and receipts out of logs, coding-agent prompts, commits and shared test artifacts. Send only the minimum required audio or transcript to the approved voice integration. Use HTTPS for deployment and least-privilege access for tools and services.

## 12. AI and third-party integrations

**Must** · Treat transcripts and model outputs as untrusted cart proposals. Validate shape, bounds, units, variant and draft version. Authenticate provider callbacks and scope them to the intended session, store and draft. Deduplicate events and protect manual edits from late results. AI can suggest draft changes. A person authorizes handoff and the owner finalizes. Keep manual entry working without a provider. Verify actual SDK methods, callback authentication, model availability and data handling against current docs and the authorized account.

## 13. Tokens, API cost and rate limits

**Must** · Stay within approved spend and test quotas. Bound audio duration, payload size, token budgets, concurrency, timeouts and retries. Rate-limit voice starts by user and store and deduplicate repeated attempts. Keep manual billing available when voice is limited. Track sessions, billed duration, model tokens and failures without logging order content. Never treat a budget alert as an enforced spending cap.

**Prefer** · Read targeted files and traces in coding-agent sessions. For application parsing, send the minimum needed transcript and context, reuse validated results where appropriate, and use fixtures for routine checks.

## 14. Dependencies

**Must** · Use the repository's package manager and lockfile. Document the purpose, license, maintenance, security and bundle impact of a dependency change before accepting it. Keep version changes scoped to the task.

**Prefer** · Reuse existing code, framework features and platform APIs before adding a library. Avoid speculative upgrades.

## 15. Performance and scalability

**Must** · Bound queue and catalog reads, paginate history, clean up listeners and avoid repeated provider calls. Check for extra operations on order review and finalization.

**Prefer** · Measure phone load time, voice latency, Firestore reads and stock transaction contention. Use measurements before introducing a new cache, worker or service.

## 16. Error handling and debugging

**Must** · Distinguish validation, permission, stale state, stock shortage, provider and connectivity failures. Preserve actionable UI feedback and log only redacted operation metadata and request IDs. Retry transient failures with bounded backoff under the original operation ID. When a write times out, verify whether it committed. Keep errors visible. Trace the failing boundary and fix the root cause while keeping safeguards in place.

## 17. Edge-case handling

**Must** · Use the README edge-case table and architecture §16 as the current checklist. When changing a related path, verify the applicable cases below. Add PRD acceptance references after the complete PRD is available.

| Area | Preserve and verify |
| --- | --- |
| Handoff | Separate IDs for simultaneous helpers, durable pending orders, an editable offline draft, and one delivery after repeated taps, reconnect or lost acknowledgement. |
| Billing and stock | Explicit owner approval for helper price discrepancies, reconfirmation after changed price or stock, cancellation without deduction, solo billing, competing stock demand and one bill on repeated finalization. Sharing can fail independently and be retried. |
| Voice and permission | Mic denial, clipped speech, provider timeout, revoked access on reconnect, and stale callbacks. Distinguish pack size from count, apply an unambiguous correction to the same line, and flag unclear SKUs or extreme quantities such as `200 kg` for review. |

## 18. Testing and quality assurance

**Must** · Run relevant verified checks before claiming completion. Exercise the normal entry point and affected fallback and role paths. Cover deterministic pricing and units, authorization boundaries, transaction concurrency and replay as applicable. Use synthetic records and nonproduction environments. When voice or sharing changes, verify on an authorized phone/browser if available and state which device and path were checked. Report failed, blocked and skipped checks separately.

**Prefer** · Follow the existing test layout. Add the smallest regression test that protects a changed behavior, especially when existing coverage would miss it. Use provider fixtures or emulators when they can reproduce the behavior faithfully.

## 19. Verified setup and project commands

The repository is implemented (see `README.md` and `ARCHITECTURE.md` §11 for results). Lint, types, unit, integration, build, E2E and `npm run demo` were run on 29 Dec 2026 (results in ARCHITECTURE.md §11). The others were run and verified on 29 Nov 2026, except `npm run dev:demo`, which was not run (development used `firebase emulators:start` plus `next dev`). The live stack was run against a real Firebase project on 29 Nov 2026 with the earlier voice integration. There is no CI workflow yet.

| Task | Command |
| --- | --- |
| Install | `npm ci` (Node ≥ 22, npm lockfile) |
| Demo stack (no `.env` needed) | `docker compose up --build` → http://localhost:3000 (override ports with `APP_PORT=…` etc.) |
| Local dev against emulators | `npm run dev:demo` (starts Auth and Firestore emulators via `npx firebase-tools@15.37.0`; needs Java 21) |
| **Safe local run** (emulators only, whatever is in `.env`) | `npm run emulators`, then `npm run demo` (`-- --voice sarvam --key-file <path>` uses Sarvam credits). A plain `npm run dev` follows `.env`, which may point at a live project. |
| Lint / types | `npm run lint` · `npm run typecheck` |
| Unit tests | `npm test` |
| Integration and security tests (emulators) | `npm run test:integration` |
| E2E (running stack) | `npx playwright install chromium`, `npm run voice:fixture`, `npm run demo -- --voice fixture --prod`, then `E2E_BASE_URL=http://localhost:3000 npm run test:e2e`. The practice-order tests also need a no-key app: `npm run demo -- --port 3101 --prod` and `E2E_NO_KEY_URL=http://localhost:3101` |
| Production build | `npm run build` (Next.js standalone) |
| Live stack | `docker compose -f docker-compose.live.yml up --build` (requires a filled `.env`) |
| Hosted deploy (Vercel; approval required) | `npx vercel@68.0.0 deploy --prod` from the linked folder (see README → Hosted deployment) |
| Live Sarvam check (billable; approval and a rupee limit required) | `npm run voice:check -- --key-file <path> --budget <rupees>` |

**Must** · Use commands and prerequisites that exist in the actual repository. Run the applicable checks in the supported environment. Record exact verified commands in the README and keep this section pointed at that source. If a command is missing or blocked, name it and state the reason.

**Must** · This is Next.js 16 (`proxy.ts` instead of middleware, async route params, Turbopack by default). Read the version-matched guides in `node_modules/next/dist/docs/` before changing framework-level code.

## 20. Git, version control and deployment

**Must** · Inspect the initial status and final diff. Preserve unrelated user work. Make focused changes and follow existing branch, commit and PR conventions. Use the approved deploy path and confirm project, environment, config, rules, indexes and rollback plan before deploying. Keep the demo or staging workflow isolated from live data. After an authorized release, smoke-test the affected owner/helper flow and report the result.

## 21. Actions requiring explicit human approval

- Change the approved stack, data model compatibility contract, auth policy or architecture boundaries. Resolve the current architecture review before using proposed choices as implementation direction.
- Introduce a paid service or a new voice provider, raise spend limits, start a new billable integration, or use live customer data with any third party.
- Run destructive database operations or live migrations, change live access rules or secrets, or export real store data. Identify environment, blast radius and recovery before obtaining approval.
- Publish or deploy externally, enable a public callback or exposure, merge to a protected branch, rewrite shared Git history, or submit hackathon materials, unless that exact action is already authorized.

## 22. Strictly prohibited actions

- Hardcode, print or commit sensitive credentials or expose protected data. Use only authorized accounts and environment targets.
- Fabricate records presented as real, assume undocumented API behavior, or report checks that were never run. Use clearly labeled synthetic fixtures for tests.
- Bypass authorization or disable validation, tests or security controls to make a task pass. Never allow AI or a helper to approve prices or finalize bills on the owner's behalf.
- Silently discard user changes, falsify success states, or execute destructive database work without specific authorization.

## 23. Documentation maintenance

**Must** · Update the canonical document when an authorized change alters its facts. PRD owns behavior, architecture owns approved design, the database spec owns data contracts, and README owns commands and setup. Link to each source from this manual. Keep open decisions marked and distinguish proposed, approved, implemented and verified states.

## 24. Communication and completion reporting

**Must** · Explain material findings, assumptions and blockers in plain language. On completion, list changed files, user-visible impact, checks run and outcomes, and any remaining risks or approval needs. Report environmental limitations and which device, provider or release checks could not be verified. Keep routine updates concise.

## 25. Definition of done

- [ ] Requested behavior or deliverable matches the authorized scope and applicable acceptance criteria.
- [ ] Existing behavior, role isolation and data integrity are preserved across the affected workflows.
- [ ] Relevant checks ran and their results are reported. Unverified acceptance-critical paths are marked pending.
- [ ] The diff and documentation reflect the actual change. Secrets, unrelated changes and unapproved costs are absent.
- [ ] Any release, migration or external action had the required approval and the outcome was verified.
