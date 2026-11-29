# Known limitations

The aim is to be honest about what this MVP does and does not do. Everything not listed here is described in the [README](../README.md) as implemented and is covered by automated tests.

## Not verified

- **Live Bolna voice: multi-item dictation.** Real spoken web calls ran end to end on 29 Nov 2026. Sarvam transcribed Hindi/Hinglish, Gemini called the BoloCart tools, and items appeared on the live draft. Turn-taking is still being tuned: with shorter end-of-speech settings, the agent acted after a mid-order pause and later items in the same breath were lost. The current template waits about 1.3 s of silence (`endpointing: 1300`); a spoken multi-item order with that setting has not been confirmed yet. See [voice-agent.md](voice-agent.md#5-verification-status).
- **Real phones.** Layouts were checked at 390 × 844 in headless Chromium. Safe areas, the software keyboard, Android Chrome and iOS Safari speech recognition and the native share sheet need checking on physical devices.
- **Live Firebase project (partly verified).** On 29 Nov 2026 the live stack ran against a real Firebase project: rules and indexes were deployed, Google sign-in and store creation worked, and live voice wrote items to drafts. The full helper → owner → finalize flow was exercised only on the emulators (automated E2E), not on the live project.
- **Performance targets** in the PRD (p95 sync < 2 s, voice 3–5 s) were not load-tested. Local E2E saw the owner's queue update 4–8 ms after the helper's acknowledged send on one machine.

## Product scope (by design for the MVP)

- **Payments** are recorded (Cash/UPI/Other, received or pending); no money is processed.
- **Receipts** are retail receipts, not GST-compliant tax invoices. Tax is configurable per product (none / inclusive / exclusive) and is never applied as a blanket rate. The discount applies to the bill total; tax amounts are computed on pre-discount line values.
- **WhatsApp** opens a click-to-chat link with a prefilled message. Nothing is sent automatically, and customer numbers are never stored.
- **One store per user.** Multi-branch management is out of scope.
- **Voice business queries** (“aaj ki sale?”), an installable PWA, background push notifications and additional regional languages are not built.

## Technical

- **The demo voice is rule-based**, not AI. It handles the PRD and README phrasing patterns plus common Hinglish and Devanagari number, unit and command words, but free-form sentences outside those patterns may need manual correction. The live Bolna path is the AI path.
- **The browser microphone needs a secure context** (HTTPS or `localhost`). Phones opening the plain-HTTP LAN address can use everything except the mic; the typed-command box still works.
- **Chrome's speech recognition** sends audio to Google's speech service. The demo-mode sheet discloses this. BoloCart itself stores no audio.
- **Rate limits are in-memory and per instance.** Running several app instances needs a shared store such as Redis. On Vercel, several function instances can run at once, so limits are approximate there.
- **Offline support is limited to drafts**, as the PRD intends (online-first). Sending, review, finalization and live voice need connectivity. Prices on an offline draft are provisional until synced. If the owner changes a draft while a helper is offline, the queued edits are replayed against the latest version. Edits to lines that no longer exist are reported, not silently merged.
- **Concurrency:** stock lives on each product document. Many simultaneous sales of one SKU contend on that document. Firestore transactions keep it correct; a sharded counter would be needed at much larger scale.
- **Receipt numbers** are sequential per store and allocated inside the finalize transaction on the store document (a contention point at very high volume).
- **Emulator data persistence** relies on export-on-exit. A hard kill of the emulator container (instead of `docker compose stop` / `down`) loses changes since the last clean stop. The seed is then recreated.
- **Fonts and icons** are self-hosted; there are no external runtime dependencies besides Firebase and, when configured, Bolna.
