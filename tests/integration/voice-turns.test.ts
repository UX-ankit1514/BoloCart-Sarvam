// Voice turns through the real routes, Firestore transactions and HTTP client, with scripted Sarvam
// replies. Proves BoloCart's behavior around the provider, not the provider's accuracy.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import "../helpers";
import { call, callForm, newId, signUp, type TestUser } from "../helpers";
import { finalizeWith, getQuote, makeStore, movementCount, stock, type StoreFixture } from "./fixture";
import { SarvamFixture, testWav, type ScriptedTurn } from "../fixtures/sarvam-server";
import { POST as turnRoute } from "@/app/api/voice/turn/route";
import { DELETE as cancelRoute, GET as statusRoute } from "@/app/api/voice/turn/[id]/route";
import { POST as speechRoute } from "@/app/api/voice/turn/[id]/speech/route";
import { POST as createOrder } from "@/app/api/orders/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as submitRoute } from "@/app/api/orders/[id]/submit/route";
import { POST as createReceipt } from "@/app/api/inventory/receipts/route";
import { POST as receive } from "@/app/api/inventory/receive/route";
import { POST as revoke } from "@/app/api/team/revoke/route";
import { adminDb } from "@/lib/server/firebase-admin";
import { resetServerConfig } from "@/lib/server/config";
import { resetRateLimits } from "@/lib/server/rate-limit";
import type { TurnResponse } from "@/lib/server/services/voice-turns";
import type { OrderLine } from "@/lib/domain/types";

const sarvam = new SarvamFixture();
let s: StoreFixture;
type Body = TurnResponse & { code?: string; details?: { heard?: string } };

const setEnv = (extra: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries(extra)) process.env[k] = v;
  resetServerConfig();
};
beforeAll(async () => {
  setEnv({ VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "test-key", SARVAM_API_BASE_URL: await sarvam.start() });
  s = await makeStore("turns");
});
afterEach(() => {
  sarvam.reset();
  resetRateLimits();
});
afterAll(async () => {
  for (const k of ["VOICE_PROVIDER", "SARVAM_API_KEY", "SARVAM_API_BASE_URL", "VOICE_DAILY_TURN_LIMIT"]) delete process.env[k];
  resetServerConfig();
  await sarvam.stop();
});

const RICE = { said: "चावल", products: ["@Rice"], quantity: 0.5, unit: "kg" as const };
const MAGGI = { said: "Maggi", products: ["@Maggi Masala Noodles"], quantity: 2, unit: "packet" as const };
const LIST: ScriptedTurn = { transcript: "आधा किलो loose चावल और 2 packet Maggi", actions: [RICE, MAGGI] };

async function draft(user: TestUser) {
  const orderId = newId();
  const res = await call<{ revision: number }>(createOrder, { token: user.token, body: { orderId } });
  return { orderId, revision: res.body.revision };
}
const read = async (orderId: string, store = s) => (await adminDb().doc(`stores/${store.storeId}/orders/${orderId}`).get()).data() as { items: OrderLine[]; revision: number; status: string; estimatedTotalPaise: number };
const say = (user: TestUser, targetId: string, revision: number, opts: { turnId?: string; target?: string; audio?: Uint8Array<ArrayBuffer>; fields?: Record<string, string> } = {}) =>
  callForm<Body>(turnRoute, { token: user.token, audio: opts.audio ?? testWav(2), fields: { turnId: opts.turnId ?? newId(), target: opts.target ?? "order", targetId, expectedRevision: revision, ...opts.fields } });
const edit = (user: TestUser, orderId: string, actions: unknown[]) => call(patchOrder, { token: user.token, params: { id: orderId }, method: "PATCH", body: { actionId: newId(), actions } });

describe("acceptance scenario, helper → owner", () => {
  it("₹140 → ₹120 by voice, one bill, one deduction", async () => {
    const riceBefore = await stock(s.storeId, "rice-loose");
    const maggiBefore = await stock(s.storeId, "maggi-70g");
    expect([riceBefore, maggiBefore]).toEqual([150_000, 6]);
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [
      LIST,
      { transcript: "20 रुपये वाली", actions: [{ op: "choose", said: "20 रुपये वाली", line: "L2", option: "B" }] },
      { transcript: "sorry, make it one packet", language: "en-IN", actions: [{ op: "set_quantity", said: "one packet", line: "L2", quantity: 1, unit: "packet" }] },
    ];
    const first = await say(s.helper, orderId, revision);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: "applied", interpretedBy: "model", reply: { kind: "question", style: "hinglish" } });
    expect(first.body.reply.text).toMatch(/35 ग्राम 10 रुपये, या 70 ग्राम 20 रुपये\?/);
    const second = await say(s.helper, orderId, first.body.revision);
    expect(second.body.result?.current_total_paise).toBe(14_000);
    const third = await say(s.helper, orderId, second.body.revision);
    expect(third.body.result).toMatchObject({ previous_total_paise: 14_000, current_total_paise: 12_000 });
    expect(third.body.reply).toMatchObject({ kind: "readback", style: "en", text: "Maggi Masala Noodles is now 1 packet. Total 120 rupees." });

    const order = await read(orderId);
    expect(order.items.map((l) => [l.productId, l.quantityBaseUnits])).toEqual([["rice-loose", 500], ["maggi-70g", 1]]);
    expect([await stock(s.storeId, "rice-loose"), await stock(s.storeId, "maggi-70g")]).toEqual([riceBefore, maggiBefore]); // a draft never moves stock

    // A lost acknowledgement: the same submission id twice.
    const submission = { submissionId: newId(), expectedRevision: order.revision };
    const sends = await Promise.all([1, 2].map(() => call(submitRoute, { token: s.helper.token, params: { id: orderId }, body: submission })));
    expect(sends.map((r) => r.status)).toEqual([200, 200]);
    const quote = await getQuote(s.owner, orderId);
    expect(quote.body.totalPaise).toBe(12_000);
    const bills = await Promise.all([1, 2, 3].map(() => finalizeWith(s.owner, orderId, quote.body)));
    expect(new Set(bills.map((b) => b.body.invoice.receiptNumber)).size).toBe(1);
    expect([await stock(s.storeId, "rice-loose"), await stock(s.storeId, "maggi-70g")]).toEqual([149_500, 5]);
    expect(await movementCount(s.storeId, "maggi-70g", "SALE")).toBe(1);
    // 5 left with a threshold of 5 is "low" under the existing at-or-below rule.
    const maggi = (await adminDb().doc(`stores/${s.storeId}/products/maggi-70g`).get()).data()!;
    expect(maggi.availableStockBaseUnits <= maggi.lowStockThresholdBaseUnits).toBe(true);
  });

  it("solo owner bills by voice; a spoken price still needs an explicit approval", async () => {
    const { orderId, revision } = await draft(s.owner);
    sarvam.queue = [{ transcript: "आधा किलो चावल 220 रुपये किलो", actions: [{ ...RICE, price_rupees: 220, price_kind: "rate" }] }];
    const res = await say(s.owner, orderId, revision);
    expect(res.body.result?.current_total_paise).toBe(10_000);
    await call(submitRoute, { token: s.owner.token, params: { id: orderId }, body: { submissionId: newId(), expectedRevision: res.body.revision } });
    const quote = await getQuote(s.owner, orderId);
    expect((await finalizeWith(s.owner, orderId, quote.body)).body.code).toBe("OVERRIDE_PENDING");
    await edit(s.owner, orderId, [{ type: "reject_override", lineId: (await read(orderId)).items[0].lineId }]);
    const bill = await finalizeWith(s.owner, orderId, (await getQuote(s.owner, orderId)).body);
    expect(bill.body.invoice.totalPaise).toBe(10_000);
  });
});

describe("stock delivery", () => {
  it("a voice draft changes nothing until the owner confirms, once", async () => {
    const before = await stock(s.storeId, "sugar-loose");
    const receiptId = newId();
    await call(createReceipt, { token: s.owner.token, body: { receiptId } });
    sarvam.queue = [{ transcript: "50 किलो चीनी आई है", actions: [{ said: "चीनी", quantity: 50, unit: "kg" }] }];
    const res = await say(s.owner, receiptId, 1, { target: "receipt" });
    expect(res.body.result?.changes[0]).toMatchObject({ productId: "sugar-loose", toBaseUnits: 50_000 });
    expect(await stock(s.storeId, "sugar-loose")).toBe(before);
    const body = { receiptId, expectedRevision: res.body.revision };
    await Promise.all([1, 2].map(() => call(receive, { token: s.owner.token, body })));
    expect(await stock(s.storeId, "sugar-loose")).toBe(before + 50_000);
    expect(await movementCount(s.storeId, "sugar-loose", "STOCK_RECEIVED")).toBe(1);
  });
  it("helpers cannot receive stock by voice, and nothing is sent to Sarvam", async () => {
    expect((await say(s.helper, newId(), 1, { target: "receipt" })).status).toBe(403);
    expect(sarvam.calls).toHaveLength(0);
  });
});

describe("one turn, one effect", () => {
  it("a repeated or simultaneous turn id is paid for and applied once", async () => {
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [{ ...LIST, llm: { delayMs: 150 } }];
    const turnId = newId();
    const both = await Promise.all([1, 2].map(() => say(s.helper, orderId, revision, { turnId })));
    // The loser either sees the turn in progress or gets the stored outcome; it never does the work.
    expect(both.filter((r) => r.status === 200 && !r.body.replayed)).toHaveLength(1);
    expect(both.every((r) => r.status === 200 || r.body.code === "VOICE_IN_PROGRESS")).toBe(true);
    const replay = await say(s.helper, orderId, revision, { turnId });
    expect(replay.body).toMatchObject({ replayed: true, status: "applied" });
    const status = await call<Body>(statusRoute, { token: s.helper.token, params: { id: turnId } });
    expect(status.body.result?.current_total_paise).toBe(10_000);
    expect((await read(orderId)).items).toHaveLength(2);
    expect([sarvam.count("/speech-to-text"), sarvam.count("/v2/chat/completions")]).toEqual([1, 1]);
  });

  it("a turn being worked on reports itself as in progress", async () => {
    const { orderId, revision } = await draft(s.helper);
    const turnId = newId();
    sarvam.queue = [LIST];
    let code: string | undefined;
    sarvam.whileInterpreting = async () => void (code = (await call<Body>(statusRoute, { token: s.helper.token, params: { id: turnId } })).body.code);
    await say(s.helper, orderId, revision, { turnId });
    expect(code).toBe("VOICE_IN_PROGRESS");
  });

  const late = async (during: (orderId: string, turnId: string) => Promise<unknown>, user = s.helper) => {
    const { orderId, revision } = await draft(user);
    await edit(user, orderId, [{ type: "add_product", productId: "eggs", quantity: 6, unit: null }]);
    const turnId = newId();
    sarvam.queue = [LIST];
    sarvam.whileInterpreting = async () => void (await during(orderId, turnId));
    const res = await say(user, orderId, revision + 1, { turnId });
    return { res, order: await read(orderId), turnId };
  };
  it("refuses a late result after a manual edit and returns what was heard", async () => {
    const { res, order } = await late((id) => edit(s.helper, id, [{ type: "add_product", productId: "pepsi-500ml", quantity: 1, unit: null }]));
    expect(res.body.code).toBe("REVISION_CONFLICT");
    expect(res.body.details?.heard).toBe(LIST.transcript);
    expect(order.items.map((l) => l.productId)).toEqual(["eggs", "pepsi-500ml"]);
  });
  it("refuses a late result after the order was sent", async () => {
    const { res, order } = await late(async (id) => call(submitRoute, { token: s.helper.token, params: { id }, body: { submissionId: newId(), expectedRevision: (await read(id)).revision } }));
    expect(res.body.code).toBe("INVALID_STATE");
    expect(order).toMatchObject({ status: "PENDING_REVIEW" });
    expect(order.items).toHaveLength(1);
  });
  it("refuses a late result after cancel; replaying it stays cancelled", async () => {
    const { res, order, turnId } = await late((_id, turnId) => call(cancelRoute, { token: s.helper.token, params: { id: turnId }, method: "DELETE" }));
    expect(res.body.code).toBe("VOICE_CANCELLED");
    expect(order.items).toHaveLength(1);
    expect((await call<Body>(statusRoute, { token: s.helper.token, params: { id: turnId } })).body.code).toBe("VOICE_CANCELLED");
  });
  it("a cancel that overtakes its own recording still wins, before anything is paid for", async () => {
    const { orderId, revision } = await draft(s.helper);
    const turnId = newId();
    sarvam.queue = [LIST];
    const cancel = () => call<Body & { cancelled?: boolean }>(cancelRoute, { token: s.helper.token, params: { id: turnId }, method: "DELETE" });
    expect((await cancel()).body.cancelled).toBe(true);
    for (let i = 0; i < 2; i++) expect((await say(s.helper, orderId, revision, { turnId })).body.code).toBe("VOICE_CANCELLED");
    expect(sarvam.calls).toHaveLength(0);
    expect((await read(orderId)).items).toHaveLength(0);
    // The next recording is a new turn and works as usual.
    expect((await say(s.helper, orderId, revision)).body.status).toBe("applied");
  });
  it("refuses a late result after the helper is removed", async () => {
    const other = await makeStore("revoked");
    const { orderId, revision } = await draft(other.helper);
    sarvam.queue = [LIST];
    sarvam.whileInterpreting = async () => void (await call(revoke, { token: other.owner.token, body: { uid: other.helper.uid } }));
    expect((await say(other.helper, orderId, revision)).status).toBe(403);
    expect((await read(orderId, other)).items).toHaveLength(0);
  });
  it("a stale revision is refused before anything is paid for", async () => {
    const { orderId } = await draft(s.helper);
    expect((await say(s.helper, orderId, 7)).body.code).toBe("REVISION_CONFLICT");
    expect(sarvam.calls).toHaveLength(0);
  });
});

describe("who can use a turn", () => {
  it("another person's draft, turn and reply all look like they do not exist", async () => {
    const { orderId, revision } = await draft(s.helper);
    const stranger = await makeStore("stranger");
    for (const user of [s.owner, stranger.owner]) expect((await say(user, orderId, revision)).status).toBe(404);
    sarvam.queue = [LIST];
    const mine = await say(s.helper, orderId, revision);
    for (const user of [s.owner, stranger.owner]) {
      expect((await call(statusRoute, { token: user.token, params: { id: mine.body.turnId } })).status).toBe(404);
      expect((await call(speechRoute, { token: user.token, params: { id: mine.body.turnId }, body: {} })).status).toBe(404);
      expect((await call(cancelRoute, { token: user.token, params: { id: mine.body.turnId }, method: "DELETE" })).status).toBe(404);
    }
  });
  it("signed-out users and people without a store are refused before the body is used", async () => {
    const outsider = await signUp("nobody");
    expect((await callForm(turnRoute, { token: "nope", fields: {}, audio: testWav(1) })).status).toBe(401);
    expect((await callForm(turnRoute, { token: outsider.token, fields: {}, audio: testWav(1) })).status).toBe(403);
  });
});

describe("spoken replies", () => {
  it("replaying audio never edits the draft and is capped", async () => {
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [{ transcript: "அரை கிலோ அரிசி", language: "ta-IN", actions: [{ said: "அரிசி", products: ["@Rice"], quantity: 0.5, unit: "kg" }] }];
    const res = await say(s.helper, orderId, revision);
    expect(res.body.reply).toMatchObject({ style: "ta", text: "Rice 500 கிராம் சேர்த்துவிட்டேன். மொத்தம் 100 ரூபாய்." });
    const speak = () => speechRoute(new Request("http://x/speech", { method: "POST", headers: { authorization: `Bearer ${s.helper.token}` } }), { params: Promise.resolve({ id: res.body.turnId }) });
    const audio = await speak();
    expect([audio.status, audio.headers.get("content-type")]).toEqual([200, "application/octet-stream"]);
    expect((await audio.arrayBuffer()).byteLength).toBeGreaterThan(500);
    expect([(await speak()).status, (await speak()).status, (await speak()).status]).toEqual([200, 200, 429]);
    expect(sarvam.calls.at(-1)!.fields).toMatchObject({ language_code: "ta-IN", speaker: "nila_ta_customer", text: res.body.reply.text });
    expect((await read(orderId)).revision).toBe(res.body.revision);
  });
  it("a failed synthesis leaves the edit saved", async () => {
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [LIST];
    const res = await say(s.helper, orderId, revision);
    sarvam.tts = { status: 500 };
    expect((await call<Body>(speechRoute, { token: s.helper.token, params: { id: res.body.turnId }, body: {} })).body.code).toBe("VOICE_BUSY");
    expect((await read(orderId)).items).toHaveLength(2);
  });
  it("a language without speech is answered on screen, not in Hindi", async () => {
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [{ transcript: "آدھا کلو چاول", language: "ur-IN", actions: [{ said: "چاول", products: ["@Rice"], quantity: 0.5, unit: "kg" }] }];
    const res = await say(s.helper, orderId, revision);
    expect(res.body).toMatchObject({ status: "applied", heard: { language: "Urdu" }, reply: { style: null, text: "Added Rice 500 grams. Total 100 rupees." } });
    expect((await call<Body>(speechRoute, { token: s.helper.token, params: { id: res.body.turnId }, body: {} })).body.code).toBe("VOICE_UNAVAILABLE");
  });
});

describe("when the provider fails", () => {
  it("falls back to the rule-based parser for clear Hindi/English, and says so", async () => {
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [{ transcript: "आधा किलो चावल और एक Diet Coke", llm: { status: 500 } }];
    const res = await say(s.helper, orderId, revision);
    expect(res.body).toMatchObject({ status: "applied", interpretedBy: "rules" });
    expect((await read(orderId)).items.map((l) => l.productId)).toEqual(["rice-loose", "diet-coke-500ml"]);
  });
  it("does not guess at other languages: the draft is unchanged and the text is returned", async () => {
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [{ transcript: "அரை கிலோ அரிசி", language: "ta-IN", llm: { status: 503, code: "model_overloaded" } }];
    const res = await say(s.helper, orderId, revision);
    expect(res.body).toMatchObject({ code: "VOICE_BUSY", details: { heard: "அரை கிலோ அரிசி" } });
    expect((await read(orderId)).items).toHaveLength(0);
  });
  it("exhausted credits are explained; retrying the same turn is not billed again", async () => {
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [{ transcript: "x", stt: { status: 402, code: "insufficient_quota_error" } }];
    const turnId = newId();
    for (let i = 0; i < 2; i++) expect((await say(s.helper, orderId, revision, { turnId })).body.code).toBe("VOICE_QUOTA");
    expect(sarvam.count("/speech-to-text")).toBe(1);
  });
  it("clipped speech keeps finished items and asks for the last one again", async () => {
    const { orderId, revision } = await draft(s.helper);
    sarvam.queue = [{ transcript: "आधा किलो चावल और 2 packet Mag", endsAtCut: true, actions: [RICE, { ...MAGGI, said: "Mag" }] }];
    const res = await say(s.helper, orderId, revision, { fields: { stoppedBy: "limit" } });
    expect(res.body.reply.kind).toBe("retry");
    expect(res.body.withheld).toEqual([{ text: "Mag", reason: "cut_off" }]);
    expect((await read(orderId)).items.map((l) => l.productId)).toEqual(["rice-loose"]);
  });
});

describe("cost bounds", () => {
  it("silence, bad audio and oversized uploads never reach Sarvam", async () => {
    const { orderId, revision } = await draft(s.helper);
    expect((await say(s.helper, orderId, revision, { audio: testWav(2, { silent: true }) })).body.status).toBe("silence");
    expect((await say(s.helper, orderId, revision, { audio: new Uint8Array(4_000) })).body.code).toBe("AUDIO_INVALID");
    expect((await say(s.helper, orderId, revision, { audio: testWav(40) })).status).toBe(413);
    expect(sarvam.calls).toHaveLength(0);
  });
  it("the store's daily limit is enforced before a request", async () => {
    setEnv({ VOICE_DAILY_TURN_LIMIT: "1" });
    const shop = await makeStore("limit");
    const { orderId, revision } = await draft(shop.helper);
    sarvam.queue = [LIST];
    const first = await say(shop.helper, orderId, revision);
    expect((await say(shop.helper, orderId, first.body.revision)).body.code).toBe("RATE_LIMITED");
    expect(sarvam.count("/speech-to-text")).toBe(1);
  });
  it("200 kg is kept as said and blocks the bill until confirmed", async () => {
    setEnv({ VOICE_DAILY_TURN_LIMIT: "300" });
    const { orderId, revision } = await draft(s.owner);
    sarvam.queue = [{ transcript: "दाल 200 kg", actions: [{ said: "दाल", quantity: 200, unit: "kg" }] }];
    const res = await say(s.owner, orderId, revision);
    expect(res.body.reply.text).toMatch(/200 किलो, सही है\?/);
    await call(submitRoute, { token: s.owner.token, params: { id: orderId }, body: { submissionId: newId(), expectedRevision: res.body.revision } });
    expect((await getQuote(s.owner, orderId)).body.blocking.map((b) => b.code)).toContain("UNUSUAL_QUANTITY");
  });
});
