# Sarvam Year-End Hackathon notes

Track: **Open Initiative**. Rules read on 25 December 2026 at [sarvam.ai/year-end-hackathon](https://www.sarvam.ai/year-end-hackathon) and its [FAQ](https://www.sarvam.ai/year-end-hackathon/faq). Building closes at **12:00 AM IST on 30 December 2026**.

> **Open question for the organizers.** BoloCart existed before this event (Wispr × Scaler, November 2026). The public rules do not say whether an existing project may enter, and no approval is claimed here. The table below separates the earlier work from this week's.

## Before and during

Baseline: commit `5d81989` (30 November 2026), with only ignore-file edits on top.

| Area | Before (Wispr × Scaler, November) | During (from 25 December) |
| --- | --- | --- |
| Voice | Bolna web call using Saaras and Bulbul around Gemini, seven callback tools, shared secret, public tunnel | Direct Saaras v4, Sarvam 105B and Bulbul v4 Flash. Bolna, its SDK, routes, template and script removed. |
| Understanding | Agent rewrote speech as a command for a Hindi/English parser | 105B proposes edits as strict JSON; new checks compare every one with what was said |
| Languages | Hindi, English, Hinglish | 11 languages plus Hinglish, detected per turn, with written and spoken replies |
| Corrections | By voice or tap, with undo | Same, plus: the changed line is marked `2 → 1`, old and new total shown, Undo beside it, pack switching |
| Reliability | Submission and finalization ids, offline drafts | Same, plus one id per voice turn, recovery after a lost answer, late results refused, and a cancelled recording refused even if it arrives late (29 December) |
| Screens | Mic card filled half the phone | Compact voice bar, one-line-per-product list, question answered in its row, queue-first owner home, separate look for stock receiving |
| Microphone check (26 December) | None. A silent or blocked mic showed up only when placing an order | **Test mic** in the voice settings: live level, silent, faint or clear, and steps to allow a blocked mic. Nothing sent or recorded |
| Rush-hour queue (27 December) | Owner scrolled through every waiting order | Search the waiting orders by helper or order number on Home and Orders → Pending. Filters the list already loaded; arrivals are still announced |
| Practice order (28 December) | Trying a correction meant speaking or typing into a real draft | **Try a practice order** in the no-key demo: pack question, `2 → 1`, Undo, on a cart that is never saved, sent or billed. Uses the rule-based parser, not Sarvam |
| Accessibility | Several controls under 44 px | 44 px targets, keyboard-only recording, 200 % text, checked at 360, 390 and 1280 px |

Unchanged from before: sign-in, roles, invitations, catalog, pricing engine, order lifecycle, atomic finalization, stock ledger, receipts, WhatsApp link, Firestore rules.

## Where each Sarvam product is used

| Product | Code | Test | Moment in the demo |
| --- | --- | --- | --- |
| Saaras v4 | `lib/server/sarvam/transcribe.ts` | `tests/unit/sarvam-client.test.ts` | “आधा किलो loose चावल और 2 packet Maggi” appears as heard |
| Sarvam 105B | `lib/server/sarvam/interpret.ts` | `tests/unit/voice-turns.test.ts` | Two lines appear; the English correction changes the right one |
| Bulbul v4 Flash | `lib/server/sarvam/speak.ts` | `tests/integration/voice-turns.test.ts` | The phone asks which Maggi, then reads the new total |

## 90-second demo

Two phones side by side, demo shop. Start from fresh data: restart the emulators, then the app.

| Time | Show | Say |
| --- | --- | --- |
| 0–10 s | Helper and owner phones | “At rush hour the helper shouts the order, the owner writes it down, and it gets repeated.” |
| 10–35 s | Helper taps Speak: **“आधा किलो loose चावल … और दो packet Maggi”**. Rice is in; Maggi asks 35 g ₹10 or 70 g ₹20. **“बीस रुपये वाली”** → ₹140. **“Sorry, make the Maggi just one packet”** → `2 → 1`, **₹120**. | “It asks only about what is unclear, and I can switch to English to correct it.” |
| 35–55 s | **Send to owner**. The owner's queue shows Rahul, the items and ₹120. **Review bill → Finalize bill.** Inventory: rice 149.5 kg, Maggi 70 g 5 packets, low stock. | “One bill, one deduction, even if I tap twice.” |
| 55–75 s | Owner: **New voice bill** in a second verified language. Then **Receive stock**: “पचास किलो चीनी आई है”. The shelf shows 50 → 100 kg only after **Confirm stock**. | “The owner can work alone. Deliveries add stock only when confirmed.” |
| 75–90 s | Airplane mode: type an item, it is saved on the phone. Back online: it sends once. | “Saaras hears it, 105B understands it, Bulbul answers. The direct Sarvam pipeline was built this week; the billing base is from November.” |

If the network is weak, use **Type** for the same sentences and say that you are doing so.

## 30-second demo without a key

For a judge who runs the repository without a Sarvam key: `npm run emulators`, `npm run demo`, **Use Helper · Rahul**, **Try a practice order**. Steps and expected totals are in the [README](../README.md#practice-order-no-microphone-no-key).

This shows the clarification, correction and Undo with the **rule-based parser and synthetic data**. It is not a demo of Sarvam voice, so keep a recording of it apart from the 90-second demo above and label it “Local practice · synthetic data”.

## Evidence checklist

- [x] Baseline commit and synthetic screenshots in [the README](../README.md#screenshots).
- [x] Live Sarvam run through the app with synthetic speech and demo data. See [test notes](voice-agent.md#5-languages).
- [x] Small phone and 200 % text checks in [the screen tests](../tests/e2e/screens.spec.ts).
- [x] Language results with their limits: [voice-agent.md](voice-agent.md#5-languages)
- [ ] The same task spoken by a person on a real Android phone and an iPhone
- [ ] Reply sentences read by a native speaker of each language you plan to claim
- [ ] New demo video of this build (the [November video](https://youtu.be/lCN7rlQtSdA) shows the old one)
- [ ] Deployed version of this build (bolocart.vercel.app still runs November's)
- [ ] Organizer's answer about existing projects
- [x] Public repository: https://github.com/UX-ankit1514/BoloCart-Sarvam

A specific point for the product feedback form: with automatic language detection, a short Gujarati answer (“₹20 વાળી”) was returned in Devanagari as Marathi (`mr-IN`) in two of four runs. Expected: Gujarati, as in the turn before. A way to pass the previous language as a hint would solve it.
