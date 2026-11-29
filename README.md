# BoloCart

A voice-first web app that helps local kirana stores turn spoken grocery lists into bills. A helper speaks the order into their phone, reviews the items, and sends the draft to the shop owner. The owner checks the order, finalizes the bill, and can share it on WhatsApp. Stock updates when the bill is finalized.

**Project** · Wispr × Scaler Hackathon  
**Status** · MVP specification. The project repository and a running build were unavailable when this README was prepared. Setup commands, file paths, and tests below describe the intended implementation.

## Why BoloCart

During a rush, the helper may call out items while the owner is serving another customer. The owner has to remember the list, check quantities and prices, and work out the total. BoloCart gives each order its own editable cart and lets the owner pick it up from a queue when they are ready. Both roles use the same mobile-first web app on their own phones.

## What each person can do

| Person | Workflow |
| --- | --- |
| **Helper / receiver** | Join the store, start an order, tap the mic, dictate the list, check the transcript and cart, fix items or quantities, and tap **Send to Owner**. Enter items manually if voice is unavailable. |
| **Shop owner** | Set up the store, manage helper access, maintain the catalog and stock, review incoming orders, correct items or prices, finalize or cancel orders, view sales, and share finalized bills through WhatsApp. |
| **Owner working alone** | Create a voice or manual draft and take it directly through review and billing from the owner view. |

### An order from start to finish

1. The helper starts a new draft and says, “Ek kilo atta, do packet 70 gram wali Maggi, aur ek Diet Coke. Atta aadha kilo kar do.”
2. The app prepares a cart with **500 g atta**, **two 70 g packs of Maggi**, and **one Diet Coke** if there is a single matching variant. Any unresolved item stays marked for review.
3. The helper checks the cart and taps **Send to Owner**. The order appears as **Pending review** on the owner’s phone.
4. The owner checks the items, stock, and final price, then taps **Finalize Bill**. The app saves the bill and deducts stock together.
5. The owner can share the saved bill on WhatsApp from the phone and find it again in sales history.

The MVP focuses on the in-store handoff, inventory updates, and a shareable bill. Online payments, delivery, customer accounts, automated WhatsApp messaging, and statutory e-invoicing are outside this specification. Validate Hindi and Hinglish on the demo device first. Broader language coverage depends on testing with local speakers and store catalogs.

## How the app works

| Step | Component | Responsibility |
| --- | --- | --- |
| Sign in and select a store | Firebase Auth and store membership | Identify the user and enforce the owner or helper role for that store. |
| Capture speech | In-app mic and Bolna Web Call SDK | Start a browser voice session using a short-lived session minted by the backend. |
| Turn speech into cart items | Bolna agent, with Sarvam preferred for speech recognition | Produce a transcript, extract items, quantities, units, pack sizes, and corrections, and support short spoken clarifications where configured. |
| Validate the cart | Application backend | Validate structured output, match store products, flag ambiguity, calculate prices from the catalog, and update the current draft. |
| Hand off the order | Application backend and Firestore | Send the reviewed draft only on an explicit click. Keep pending orders visible in the owner’s queue. |
| Finalize the bill | Application backend and a Firestore transaction | Recheck permissions, prices, stock, and order state. Save one bill, record stock movements, and mark the order finalized as one operation. |

**Voice provider decision.** Bolna is the planned in-app voice integration. Choose its exact speech, language-model, and voice settings during the Android pilot. If the team chooses a one-way tap-and-review flow, direct Sarvam speech-to-text with Claude API parsing is an alternative from the feasibility review. Wispr Flow can supply text through the draft input when available. In each flow, the app checks the cart and a person approves the handoff and bill.

The voice agent’s authenticated callback is scoped to a single draft and can propose line changes. The backend resolves products using store aliases such as `aata` and `atta`, and distinguishes the quantity purchased from the size of one pack. A language model’s output passes through the same validation as manual edits. [Bolna integration feasibility report](https://chatgpt.com/library?file_id=libfile_41cf2768fbac8191aae996b75f579c9d&account_id=personal) · [Bolna Web Calls](https://www.bolna.ai/web-calls)

### Orders and data

Orders normally move from **Draft → Pending review → Finalized**. A draft or pending order can be cancelled before billing. A cancelled order has no bill or stock deduction. A solo owner can go from draft to finalization after reviewing it. **Saved on this device** and **Waiting to sync** describe connectivity, while **Sent** requires a successful server response.

| Data | What it holds |
| --- | --- |
| Store and members | Store profile, Firebase user IDs, owner/helper roles, and active or revoked access. |
| Product catalog | Store-specific SKU or product variant, aliases, supported sell units, pack size, current price, and available stock. |
| Draft and order | Unique order ID, store, creator, status, timestamps, and quantity, unit, and product for each line. Unresolved lines record a review reason. |
| Finalized bill and stock movements | Order reference, bill number, confirmed line prices and totals, and the stock change for each product. |
| Local draft | Editable cart and pending send ID on the current device until the app can sync. |

Every request checks current store membership. Helpers can edit their own drafts and hand them off. Owners can review orders, approve price changes, manage stock, and revoke helper access. Use Firestore Security Rules for browser access and enforce the same permissions in server handlers, including when a helper reconnects with a queued send. Keep provider keys server-side. The proposed default is to save the cart and bill and omit raw audio from BoloCart’s own storage. Confirm provider-side audio and transcript retention before a store pilot.

For billing, store INR amounts in paise and normalize measured quantities to a consistent stock unit, such as grams or millilitres. Sell packaged goods by pack count. If the price or stock changes during review, show the new value and ask the owner to confirm. Use an order-based retry key for finalization and a stable send ID for handoff. A retry should return the existing result when an earlier request already succeeded. [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions)

## Edge cases to verify

| Situation | Expected result |
| --- | --- |
| Two helpers take orders at once | Each gets its own draft and order ID. Both orders reach the owner queue with their own items. |
| The owner is busy | Orders remain in **Pending review** and are available after the owner refreshes or reconnects. |
| A helper enters an incorrect price | Show the catalog price and require the owner’s approval for a change before finalizing. |
| The helper taps send twice, or the network drops after saving | Reuse the same send ID. The owner receives one order. |
| A customer cancels before the bill is finalized | Mark the order **Cancelled** and leave inventory unchanged. |
| A helper’s access is revoked | Reject new sessions and server writes immediately after revocation, including queued writes when the helper reconnects. |
| The owner is working alone | The owner can create, edit, and finalize an order without a helper account. |
| Connectivity drops | Keep the draft on the device. Let the user edit it or use manual entry. Retry the send on reconnect with the original ID and show **Sent** after server confirmation. |
| “Maggi 0.5 kg” or “two 70 g Maggi packs” | Ask for a variant when a 500 g match is unclear. For two 70 g packs, record two units of the 70 g SKU. |
| “One kilo atta … actually half a kilo” | Update the same line to 500 g. Show ambiguous references for review. |
| “Dal 200 kg” | Preserve the spoken quantity, flag the outlier and prompt the user to confirm or correct the unit and dal variant. |
| The mic is denied, speech is clipped, or the provider times out | Keep existing lines, show an actionable retry, and allow manual entry. |
| Two orders would consume the same remaining stock | Commit the first valid bill. Flag the shortage on the other order and let the owner revise it. |
| Finalize is double-tapped or WhatsApp sharing fails | Keep a single saved bill and stock deduction. Let the owner reopen that bill and retry sharing. |

## Developer setup

### Stack

| Layer | MVP choice |
| --- | --- |
| Interface | One mobile-first web app with owner and helper views. Next.js App Router, React, and TypeScript are the proposed implementation defaults. |
| Backend | Proposed Node.js server routes in the same app, with Firebase Admin for authorized database operations. |
| Identity and database | Firebase Auth and Cloud Firestore, with store-scoped access and an owner queue. |
| Voice | Bolna Web Call SDK and an agent configured for the demo catalog. Sarvam is the preferred speech recognition provider for the pilot. |
| Packaging and hosting | Docker Compose for the reproducible demo setup. Use an HTTPS host for phone testing. The deployment provider is open. |

### Run locally after the repository is scaffolded

1. Install Git and the Node.js version pinned by the repository. Install Docker with Compose for the container workflow.
2. Create a development Firebase project and web app. Enable the chosen sign-in method, create Firestore, and apply the project’s rules and indexes. Use test owner and helper accounts that belong to the same store.
3. Create a Bolna agent, configure speech and any draft-update callbacks, and get the API key and agent ID. Seed a demo catalog with atta, dal, Diet Coke, and distinct Maggi variants. Use a reachable HTTPS endpoint for any provider-to-backend callback.
4. From the repository root, copy the environment template and run the development server once the files and scripts exist.

```bash
cp .env.example .env.local
npm ci
npm run dev
```

Open `http://localhost:3000` on your development machine. For a two-phone demo, open the same HTTPS deployment on both phones and grant microphone access on the helper’s device.

Once the repository contains a Dockerfile and Compose configuration, run the container workflow from its root.

```bash
cp .env.example .env.local
docker compose up --build
```

Configure Compose to pass the environment variables to the app. With Next.js, supply the public Firebase web configuration at build time when building the Docker image. Keep private values in the server runtime environment. Check the repository’s Compose port mapping for its local URL. [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables)

### Environment template

These names are proposed for `.env.example`. Use empty values in the committed template.

| Variables | Purpose |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase web app configuration, visible to the browser. |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Server credentials when using an explicit service account. Managed environments can use Application Default Credentials where configured. |
| `BOLNA_API_KEY`, `BOLNA_AGENT_ID` | Server-side Bolna configuration for issuing browser sessions. |
| `BOLNA_CALLBACK_SECRET` | App-owned secret for authenticated draft callbacks, if that callback route is enabled. |
| `SARVAM_API_KEY`, `ANTHROPIC_API_KEY` | Needed only by the optional direct Sarvam and Claude API implementation. |

### Proposed repository layout

```text
app/                      Owner and helper views, plus server API routes
lib/                      Auth, catalog matching, voice, billing, and inventory logic
firebase.json             Firebase project tooling configuration
firestore.rules           Store and role access rules
firestore.indexes.json    Database indexes used by app queries
docs/                     PRD, architecture, database notes, and demo instructions
.env.example              Environment variable names with empty values
Dockerfile
compose.yaml
README.md
```

## Test and demo

- **Core demo** · Open the helper and owner views on two phones. Dictate three items and correct one quantity. Review the draft, tap **Send to Owner**, and confirm exactly one order appears. Finalize it, verify the sales entry and stock change, and open the WhatsApp share action.
- **Recovery demo** · Turn off the helper’s network before sending. Verify the draft remains, reconnect, and confirm the order appears once. Cancel another order before billing and check that stock stays the same.
- **Voice pilot** · Run the same 20 orders with two speakers on the demo Android phone in quiet and noisy conditions. Track exact orders, correct line items, manual edits, and median and 95th-percentile delay from stopping speech to seeing the draft. Verify that unclear items and extreme quantities are flagged.
- **Developer checks** · Run the repository’s lint, type, test, and production build scripts once defined. Cover catalog matching, role permissions, repeat sends, and concurrent finalization. Test mobile microphone permission and WhatsApp handoff on the actual demo devices.

## Hackathon handoff

Prepare the repository link, the README and PRD, a working demo URL or reproducible Compose setup, and a short walkthrough showing both roles. Include demo sign-in instructions and the sample catalog. Check the current round brief for required formats and show the exact role of Wispr Flow or Bolna in the submitted demo.

## Contributing and license

Use an isolated development Firebase project and a sample catalog when changing the ordering or billing flow. In a pull request, describe the change and how you verified it on the helper and owner screens. Include new variable names in `.env.example` and keep live keys and customer data out of the repository.

License has yet to be selected. See the project PRD for product scope and the architecture and database docs when they are added for implementation details.
