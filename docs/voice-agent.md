# BoloCart voice: live Bolna agent and demo voice

BoloCart has two real voice paths. Both end in the same server-side validation, catalog matching and pricing.

| Path | When | Pipeline |
| --- | --- | --- |
| **Live AI voice (Bolna)** | `BOLNA_API_KEY`, `BOLNA_AGENT_ID` and `BOLNA_TOOL_AUTH_SECRET` are set and `VOICE_PROVIDER` is `auto` or `bolna` | Browser mic → Bolna Web Call SDK (WebRTC) → Sarvam STT → LLM → **BoloCart tool endpoints** → Firestore draft (the owner/helper UIs update live) → Sarvam TTS reply |
| **Demo voice** | No Bolna credentials (default `docker compose up`) | Browser Web Speech API (`en-IN` Hinglish or `hi-IN` Hindi) → `/api/voice/transcript` → **rule-based parser (no AI)** → the same action engine |
| **Typed command** | Always | Text box → the same parser. Works with Wispr Flow dictation and offline (the parser runs on the device and the edits are queued). |

The UI always labels the active path. The demo path never claims to be AI.

## 1. Session binding (how the agent is authorized)

```text
helper taps mic ──► POST /api/voice/session {target: order, targetId, language}
                     ├─ verify Firebase ID token + ACTIVE membership
                     ├─ draft must be the caller's own and editable
                     ├─ per-store daily limit, one live session per user, rate limit
                     ├─ create voiceSessions/{id}: sha256(token), uid, storeId, target, mode, expiresAt
                     └─ POST {BOLNA_API_BASE_URL}/web-call/session
                          { agent_id, user_data: { session_token, store_name, mode, agent_language } }
                          ← ephemeral WebRTC session (~120 s, single use) returned to the browser
browser ── WebRTC ──► Bolna agent (prompt contains {{session_token}})
Bolna ── POST /api/voice/tools/<tool>  Authorization: Bearer BOLNA_TOOL_AUTH_SECRET
          body: { session_token, command | actions, heard_text, … }
          ├─ timing-safe secret check
          ├─ session lookup by token hash → must be ACTIVE and unexpired
          ├─ re-check the user's membership (revocation stops voice immediately)
          ├─ tool must match the session mode (billing vs inventory)
          ├─ duplicate payload within 3 s → applied once
          └─ command → deterministic parser, or actions → zod → domain engine (draft only)
```

- `user_data` is built **on the server**. Anything the browser sends is ignored.
- The Bolna API key never reaches the browser.
- Voice can change **only the bound draft**. It can never submit, approve prices, finalize or confirm stock; owner-review actions are stripped and rejected.
- A late or replayed callback against an ended, expired, revoked or already-submitted order is rejected.
- `user_data` is stored in Bolna's call history. The session token is short-lived (max session plus 30 s) and useless without the separate tool secret.

## 2. Create the agent

Prerequisites:
- A Bolna account with an API key ([platform.bolna.ai](https://platform.bolna.ai)).
- **Web calls enabled.** The Web Call SDK is a beta feature that Bolna enables on request. Without it, the SDK reports `at_capacity` with scope `not_enabled`.
- A **public HTTPS** URL for the app that Bolna can reach. For local testing: `cloudflared tunnel --url http://localhost:3000`. If you restrict inbound IPs, allow Bolna's documented source IPs: 13.203.39.153, 13.126.9.249, 13.202.133.53.

```bash
cp .env.example .env
# set BOLNA_API_KEY, BOLNA_CALLBACK_BASE_URL=https://<public-host>,
#     BOLNA_TOOL_AUTH_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
npm ci
npm run bolna:sync-agent -- --dry-run      # inspect the payload (secret redacted)
npm run bolna:sync-agent                   # POST /v2/agent → prints the agent id
# put BOLNA_AGENT_ID=<id> in .env and restart the app
```

The template `config/bolna-agent.template.json` contains:
- **Transcriber:** Sarvam `saaras:v4`, language `hi`, with grocery keywords.
- **LLM:** `google` / `gemini-2.5-flash`, temperature 0.2. The PRD prefers a Gemini Flash-class model; Claude Haiku-class is the alternative.
- **Synthesizer:** Sarvam `bulbul:v4-flash`, voice `aparna_hi_customer`, Hindi.
- **Input/output:** `freeswitch` (Bolna's web-calling transport).
- **Seven custom functions:** `apply_order_actions`, `resolve_clarification`, `get_order_summary`, `undo_order_action`, `search_products`, `prepare_stock_receipt` and `get_stock_summary`. Each POSTs to `{BOLNA_CALLBACK_BASE_URL}/api/voice/tools/<name>` with `api_token: Bearer <secret>`.
- **The system prompt:** the PRD §18 rules plus tool-usage instructions. `{{session_token}}`, `{{store_name}}`, `{{mode}}` and `{{agent_language}}` are filled from `user_data`.

> **Verify before relying on it:**
> - The model and voice IDs (check them with Bolna's *List TTS providers* / *List voices* APIs).
> - The `freeswitch` transport for your account.
> - That the dashboard shows the custom functions.
>
> You can also paste the template's prompt and functions into the Bolna dashboard instead of using the script.

### Why the agent sends a `command`, not raw JSON

Bolna fills `%(name)s` placeholders straight into each function's JSON body template, and a JSON array inside a JSON string is fragile there. The agent therefore rewrites the user's words into one plain, quote-free command, e.g. `aadha kilo chawal, 2 packet Maggi 70 gram wali, ek Diet Coke` or `Maggi 1 kar do`. The server runs that command through the same tested parser as demo voice. The endpoint also accepts an `actions` JSON array (validated with zod) for agents or providers that can send structured data.

## 3. Tool contract

| Tool | Body | Effect |
| --- | --- | --- |
| `apply_order_actions` | `session_token`, `command` (or `actions`), `heard_text` | Adds/changes/removes draft lines. Returns the PRD §17.2 result: `status`, `applied_items`, `unresolved_items[{product_query, reason, options}]`, `current_total_paise`, `speak` |
| `resolve_clarification` | `session_token`, `choice` | Resolves the pending “which one?” item (`20 rupaye wala`, `70 gram wali`, `moong`) |
| `get_order_summary` | `session_token` | Items and total (read-only) |
| `undo_order_action` | `session_token` | Restores the previous draft state |
| `search_products` | `session_token`, `query` | Up to 6 matching catalog products with prices |
| `prepare_stock_receipt` | `session_token`, `command`/`actions`, `heard_text` | Inventory mode only: adds lines to the stock receipt draft (the owner confirms in the app) |
| `get_stock_summary` | `session_token` | Inventory mode only: reads back the receipt draft |

Errors return `{ code, message }`, for example `VOICE_SESSION_INVALID` (401), `FORBIDDEN` (403, wrong mode) or `VALIDATION_FAILED` (422, invalid AI output). The agent is instructed to tell the user to continue manually.

## 4. Cost controls

- **Server:** `VOICE_MAX_SESSION_SECONDS` (default 90) sets the session expiry, plus an auto-hang-up in the browser. `VOICE_DAILY_SESSION_LIMIT` (default 100 per store per day) is enforced at mint. There is also one live session per user and per-user mint/tool rate limits.
- **Browser:** hangs up after `VOICE_IDLE_TIMEOUT_SECONDS` (default 20) without audio activity. The agent template also sets `call_terminate: 90` and `hangup_after_silence: 20`.
- **Settings → Voice usage today:** sessions, commands, failed commands, estimated seconds and bills finalized (`stores/{id}/usage/{date}`). Divide provider invoices by finalized bills to estimate cost per bill.

## 5. Verification status

| Check | Status |
| --- | --- |
| Tool endpoint security: secret, session, expiry, duplicates, invalid output, mode binding, server-built `user_data` | Automated tests (`tests/security/voice-tools.test.ts`) with the Bolna mint API stubbed |
| Demo voice parser on every PRD/README utterance (Hinglish + Devanagari) | Automated tests (`tests/unit/voice-engine.test.ts`) |
| Browser speech recognition in Chrome on `localhost` | Manual check required on your device (headless tests use the typed-command input) |
| **Real Bolna web call end to end** | **Not verified.** It needs a Bolna account with web calls enabled, a created agent and a public HTTPS callback. Run section 2, then try: *“Aadha kilo chawal, ek Diet Coke aur do packet Maggi”* → the agent asks which Maggi → *“bees rupaye wala”* → items appear on screen. |

## 6. Troubleshooting

| Symptom | Fix |
| --- | --- |
| “Live AI voice is not configured” | Set all three: `BOLNA_API_KEY`, `BOLNA_AGENT_ID`, `BOLNA_TOOL_AUTH_SECRET` (24+ characters) |
| SDK `at_capacity` (`not_enabled`) | Ask Bolna to enable web calls on the account |
| SDK `microphone_denied` | Allow the mic. The page must be HTTPS or localhost. |
| Agent talks but nothing appears | Check that `BOLNA_CALLBACK_BASE_URL` is reachable over HTTPS. The tool secret in the agent must match `.env`. App logs show `/api/voice/tools/:tool` with the status code. |
| `VOICE_SESSION_INVALID` | The session expired (default 2 min), the helper was removed, or the order was already sent. Tap the mic again. |
