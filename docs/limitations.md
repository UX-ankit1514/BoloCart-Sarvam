# Known limitations

The aim is to be honest about what this MVP does and does not do. Everything not listed here is described in the [README](../README.md) as implemented and is covered by automated tests.

## Not verified

- **Sarvam voice with real people.** On 25 December 2026 all 11 languages and Hinglish completed the cart task, and the full scenario ran through the app with live services. The speech was synthetic and clean. Accents, several people talking, shop noise and phone microphones are untested, so expect lower accuracy. Details: [voice-agent.md](voice-agent.md#5-languages).
- **Reply sentences** outside English were written without native review.
- **The microphone check** was tried with generated sound in desktop Chromium. Its “faint” level is a judgement, not tuned on real phones, and it cannot tell speech from steady noise.
- **The queue search** was tried in desktop Chromium and WebKit with phone-size touch screens, not on a real phone or in a real rush.
- **The practice order** was tried in desktop Chromium and WebKit with phone-size touch screens, not on a real phone or by a first-time user.
- **Docker and the hosted deployment** were not run for this build.
- **Real phones.** Layouts were checked at 360 × 800, 390 × 844 and 1280 px in headless Chromium. Safe areas, the software keyboard, recording and playback on Android Chrome and iOS Safari, and the native share sheet need checking on physical devices.
- **Live Firebase project (partly verified).** On 29 Nov 2026 the live stack ran against a real Firebase project: rules and indexes were deployed, and Google sign-in and store creation worked with the November version. The full helper → owner → finalize flow was exercised only on the emulators (automated E2E), not on the live project.
- **Performance targets** in the PRD (p95 sync < 2 s, voice 3–5 s) were not load-tested. Local E2E saw the owner's queue update 4–8 ms after the helper's acknowledged send on one machine.

## Product scope (by design for the MVP)

- **Payments** are recorded (Cash/UPI/Other, received or pending); no money is processed.
- **Receipts** are retail receipts, not GST-compliant tax invoices. Tax is configurable per product (none / inclusive / exclusive) and is never applied as a blanket rate. The discount applies to the bill total; tax amounts are computed on pre-discount line values.
- **WhatsApp** opens a click-to-chat link with a prefilled message. Nothing is sent automatically, and customer numbers are never stored.
- **One store per user.** Multi-branch management is out of scope.
- **Voice business queries** (“aaj ki sale?”), an installable PWA and background push notifications are not built. Menus are in English.

## Technical

- **The demo voice is rule-based**, not AI. It handles the PRD and README phrasing patterns plus common Hinglish and Devanagari number, unit and command words, but free-form sentences outside those patterns may need manual correction. Sarvam voice is the AI path. Typed commands always use the rules, so typing works in English, Hindi and Hinglish only.
- **Everyday words can still be missing from those rules.** For example “khula chawal” is not matched; say “chawal” or “loose chawal”. Unknown items are kept on the list for review, never guessed.
- **Cancel needs a connection (recorded voice).** A cancelled recording is refused even when it reaches the server after the Cancel. But if the phone drops offline just then, so the Cancel never arrives and the recording did, the items can still be added. They are visible and can be undone or removed.
- **The practice order is a fixed example**, not a tutorial for every feature. It has two sentences and the normal quantity controls, always uses the original demo catalog (not prices you changed in Inventory), and stops before **Send to owner**.
- **One recording is at most 25 seconds.** Longer orders take several turns on the same draft. There is no live streaming recognition, so text appears after Stop.
- **Spoken replies depend on Bulbul's response time.** The first sound usually came about half a second after the request. A reply that is more than 5 seconds late is not played; it stays on screen and can be replayed.
- **The queue search covers waiting orders only**, and only the oldest 100, which is what the owner's screen loads. It needs the whole order number and does not correct misspelled names. It is not kept when the owner opens an order and comes back.
- **Very large catalogs:** at most 160 product names go to the model per turn, the likeliest first. In scripts other than Latin and Devanagari the server cannot rank by sound, so a product outside those 160 may come back as “not in the catalog”.
- **Voice turn records** in `voiceSessions` have an `expiresAt` field but are not deleted automatically. Add a Firestore TTL policy on that field for a live project.
- **The browser microphone needs a secure context** (HTTPS or `localhost`). Phones opening the plain-HTTP LAN address can use everything except the mic; the typed-command box still works.
- **Chrome's speech recognition** sends audio to Google's speech service. The demo-mode sheet discloses this. BoloCart itself stores no audio.
- **Rate limits are in-memory and per instance.** Running several app instances needs a shared store such as Redis. On Vercel, several function instances can run at once, so limits are approximate there.
- **Offline support is limited to drafts**, as the PRD intends (online-first). Sending, review, finalization and voice need connectivity. Prices on an offline draft are provisional until synced. If the owner changes a draft while a helper is offline, the queued edits are replayed against the latest version. Edits to lines that no longer exist are reported, not silently merged.
- **Concurrency:** stock lives on each product document. Many simultaneous sales of one SKU contend on that document. Firestore transactions keep it correct; a sharded counter would be needed at much larger scale.
- **Receipt numbers** are sequential per store and allocated inside the finalize transaction on the store document (a contention point at very high volume).
- **Emulator data persistence** relies on export-on-exit. A hard kill of the emulator container (instead of `docker compose stop` / `down`) loses changes since the last clean stop. The seed is then recreated.
- **Fonts and icons** are self-hosted; there are no external runtime dependencies besides Firebase and, when switched on, Sarvam.
