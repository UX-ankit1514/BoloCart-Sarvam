# BoloCart voice: direct Sarvam pipeline

BoloCart calls three Sarvam services from its own server. There is no agent platform, browser SDK, callback or public tunnel in between. (Until 30 November 2026 voice ran through a Bolna web call; that version is commit `5d81989`.)

| Path | When | Pipeline |
| --- | --- | --- |
| **Sarvam voice** | `VOICE_PROVIDER=sarvam` and `SARVAM_API_KEY` | Tap → record → tap → Saaras v4 → Sarvam 105B → BoloCart checks and edits the draft → Bulbul v4 speaks the result |
| **Demo voice** | Default, no key | The browser's own speech recognition → **rule-based parser (no AI)** → the same draft engine |
| **Typed commands** | Always, also offline | Text → the same rule-based parser. Never sent to an AI. |

The choice is explicit. A key on its own does not start paid voice, leftover `BOLNA_*` values are ignored (the server logs that), and `VOICE_PROVIDER=sarvam` without a key is a startup error rather than a quiet fallback.

## 1. One turn

```mermaid
sequenceDiagram
  participant P as Phone
  participant B as BoloCart server
  participant F as Firestore
  participant S as api.sarvam.ai
  P->>P: tap Speak, record 16 kHz WAV, tap Stop
  P->>B: POST /api/voice/turn (WAV, turnId, draft, revision)
  B->>B: membership, role, limits, WAV length, silence
  B->>F: claim turnId, reserve today's allowance
  B->>S: 1. Saaras v4 · POST /speech-to-text
  S-->>B: transcript, language, word times
  B->>F: turn still wanted? draft unchanged?
  B->>S: 2. Sarvam 105B · POST /v2/chat/completions
  S-->>B: proposed edits (strict JSON)
  B->>B: grounding checks, catalog, units, prices
  B->>F: one transaction: draft + turn outcome
  B-->>P: what changed, new total, reply text
  P->>B: POST /api/voice/turn/{id}/speech
  B->>S: 3. Bulbul v4 Flash · POST /text-to-speech/stream
  S-->>P: audio, played while it arrives
```

| Service | Model and request | Code |
| --- | --- | --- |
| Speech to text | `saaras:v4`, `mode=codemix`, automatic language, word timestamps, up to 50 catalog `keyterms` | `lib/server/sarvam/transcribe.ts` |
| Interpretation | `sarvam-105b-conversations` on V2, temperature 0, strict `json_schema`, 1,500 output tokens at most. `SARVAM_CHAT_MODEL=sarvam-105b` is the documented alternative. | `lib/server/sarvam/interpret.ts` |
| Text to speech | `bulbul:v4-flash`, one persona per language, streamed 24 kHz PCM | `lib/server/sarvam/speak.ts` |

Requests use native `fetch` with the `api-subscription-key` header. The key is read from the server environment and never reaches the browser, a log or a response.

## 2. The model proposes, BoloCart decides

The model sees short keys (`c12` for a product, `L2` for a line, `A`/`B` for an open choice), not product ids. It never sees stock or catalog prices, only the prices inside a question it has to answer. `lib/domain/voice-interpretation.ts` then checks every proposal against the transcript:

- A product must have been said. Otherwise it is held back and shown as “Not added, please check”.
- A pack size or price counts only if that number was spoken. Otherwise the shop is asked which one.
- The shop's own aliases beat the model (“dal” is whatever this shop calls dal), and a general word such as “biscuit” stays a question.
- “One more” needs a word that means more. Without it a number is the new quantity.
- An unfinished last item is never applied. If the time limit stops the recording mid-speech, the last item is held back even if it looks complete.
- A spoken price is only a proposal, for the owner too. It has to be approved on the bill.

The edit then runs through the same engine, transaction and limits as a tap. Voice cannot send, finalize, approve prices, confirm stock or share; those actions do not exist in its schema.

Replies are fixed sentences filled from the validated result (`lib/domain/voice-reply.ts`), not model text, so the app cannot claim something it did not do.

## 3. One turn, one effect

- `turnId` is the operation id. It is claimed in Firestore before any paid call. A repeat returns the first outcome without a new call or a new edit.
- A turn is bound to one person, one draft and one revision. If the draft is edited, sent or cancelled, or the helper is removed while Sarvam is working, the result is refused. What was heard is returned so it can be fixed as text.
- **Cancel** closes the `turnId` even if the recording is still uploading, so it is refused on arrival, before any paid call.
- After a dropped connection the phone asks `GET /api/voice/turn/{id}` what happened. If it gets no answer it keeps the recording, and **Send again** repeats the same `turnId`, which cannot count twice.
- Replaying a reply uses the clip already on the phone. It never touches the draft.
- If 105B is down or its answer is unusable, clear Hindi/English text goes through the rule-based parser and the screen says so. Other languages are not guessed at.

## 4. Limits and cost

| Control | Default |
| --- | --- |
| Recording length (`VOICE_MAX_RECORDING_SECONDS`) | 25 s, hard maximum 28 (Saaras REST accepts 30) |
| Turns per store per day (`VOICE_DAILY_TURN_LIMIT`) | 300 |
| Recorded seconds per store per day (`VOICE_DAILY_SECONDS_LIMIT`) | 3,600 |
| Turns per minute | 15 per person, 60 per store |
| At the same time | 1 per person, 6 per store |
| Retries | One, only after 429, 502 or 503. Never after a timeout, which may already be billed. |
| Spoken reply | 3 requests per turn, within 10 minutes |

The server measures the WAV itself, so the length cannot be faked, and silence is answered without a paid call. **Settings → Voice usage today** shows turns, seconds and an estimate at list price. In the live app run on 25 December 2026, four turns came to an estimated ₹0.63.

Privacy: BoloCart keeps no audio. The draft keeps the last heard sentence (300 characters), as before. The turn record keeps the outcome and reply text so a retry can be answered; it has no transcript. Logs contain timings, token counts and language only.

### Microphone check

**Test mic** in the voice settings answers one question before an order is spoken: does this phone's microphone pick up sound? It asks for permission only on tap, shows the same live meter as a recording, and stops by itself after 10 seconds.

<img src="screenshots/14-mic-check.png" width="260" alt="Voice settings with the microphone check listening: a live level meter and the message Sound is coming through clearly">

*Synthetic sound in a test browser.*

| Result | Rule |
| --- | --- |
| Can't hear anything | Less than 0.25 s in total above the level the server treats as silence (RMS 0.004). The app and the server share this number. |
| Faint | Above that, but less than 0.25 s in total at RMS 0.02 or more |
| Clear | At least 0.25 s in total at RMS 0.02 or more |

It sends nothing to BoloCart or Sarvam, keeps no audio and does not touch the order. Its only request is for the small recorder script. Closing the sheet turns the microphone off, even if the browser is still asking for permission. It measures loudness only: steady noise can pass, and a clear result does not mean the words will be understood. The 0.02 line is a judgement that still has to be tried on real phones.

Code: `components/voice/mic-check.tsx`, `lib/domain/mic-level.ts`. Tests: `tests/unit/mic-level.test.ts`, `tests/e2e/mic-check.spec.ts`.

## 5. Languages

Checked on 25 December 2026 with the final code: `npm run voice:check -- --detect`. In each language, four turns: a list with an unclear item, the answer, a correction to one packet, and “one more”. **The speech was synthetic** (Bulbul speaking a script in a quiet setting, with a different voice from the replies).

| Language | Detected and recognized (Saaras) | Cart task (105B + engine) | Spoken reply (Bulbul) | Screen text |
| --- | --- | --- | --- | --- |
| English (India) | 4/4 | 4/4 | Yes | Full |
| Hindi | 4/4 | 4/4 | Yes | Replies and questions |
| Bengali | 4/4 | 4/4 | Yes | Replies and questions |
| Gujarati | 4/4 | 4/4 | Yes | Replies and questions |
| Kannada | 4/4 | 4/4 | Yes | Replies and questions |
| Malayalam | 4/4 | 4/4 | Yes | Replies and questions |
| Marathi | 4/4 | 4/4 | Yes | Replies and questions |
| Odia | 4/4 | 4/4 | Yes | Replies and questions |
| Punjabi | 4/4 | 4/4 | Yes | Replies and questions |
| Tamil | 4/4 | 4/4 | Yes | Replies and questions |
| Telugu | 4/4 | 4/4 | Yes | Replies and questions |
| *Hinglish (a mix, not an extra language)* | 4/4 | 4/4 | Yes | Replies and questions |

What this does **not** show: real people, accents, shop noise or phone microphones. Reply sentences outside English have not been reviewed by native speakers. Menus and buttons are in English, and product names stay as they are in the catalog.

- **Auto** follows the speaker each turn. A reply of one or two words is weak evidence (in two of four runs Saaras returned a short Gujarati answer as Marathi), so the reply language changes only after about three real words.
- Saaras also recognizes 12 more languages, among them Urdu, Assamese and Nepali. BoloCart does not offer them because it could not check them. If one is detected, the items are still tried, the answer is shown on screen, and nothing is spoken in Hindi instead.
- Odia is `od-IN` on both speech endpoints used here.

## 6. What was verified

| Check | Result (25 December 2026) |
| --- | --- |
| Every language, four turns each | 48/48 turns correct |
| Interpretation edge cases (`--text`): mixed units, self-correction, pack vs count, 200 kg, injection, unfinished speech… | 18/18 |
| Real app, live services, Chromium's microphone fed synthetic speech, two signed-in phones | ₹140 → ₹120, one bill, rice 150 → 149.5 kg, Maggi 70 g 6 → 5. Delivery of 50 kg sugar and 20 kg atta added only after confirming. |
| Speed in the app | Cart updated 1.0–1.7 s after Stop. First sound 1.6 s after Stop (one measured turn). Bulbul alone: first audio after 0.2–1.1 s in each of the 12 reply styles. |
| Safety rules, retries, late results, permissions, limits | Automated, with scripted provider answers (`tests/integration/voice-turns.test.ts`) |
| Real phone, real voice, real shop | **Not done** |

Problems the live runs exposed, all fixed and covered by tests: “Maggi 1 packet kar do” read as *add one* in five languages; an invented “0.5 kg” for “thoda chawal”; “biscuit” guessed as one brand; one mistyped key discarding a five-item order; whole-clip speech taking 2–5 s, now streamed.

## 7. Run it

```bash
npm run emulators                                        # terminal 1
npm run demo -- --voice sarvam --key-file ../.env        # terminal 2 · uses your Sarvam credits
npm run voice:check -- --key-file ../.env --budget 20    # billable language check, stops at ₹20
npm run voice:fixture                                    # scripted answers for tests, no key, not Sarvam
```

On a server, set `VOICE_PROVIDER=sarvam` and `SARVAM_API_KEY` like any other secret.

| Symptom | Meaning |
| --- | --- |
| “Voice credits have run out” | Sarvam returned 402. Add credits; retrying does not help. |
| “Voice is not set up correctly” | The key was refused (403) or a request was rejected. The server log has the status and error code. |
| “The list changed while you were speaking” | The draft was edited during the turn. Nothing was added; the sentence is kept as text. |
| “I couldn't hear anything” | The recording was silent, so nothing was sent to Sarvam. Open the voice settings and tap **Test mic**. |
| No Speak button response on a phone | The microphone needs HTTPS or `localhost`. Typing works everywhere. |
