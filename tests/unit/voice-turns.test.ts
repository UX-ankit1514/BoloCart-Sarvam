// From an (untrusted) interpretation to a draft edit and a reply. No network, no emulator.
import { describe, expect, it } from "vitest";
import { applyOrderActions, type OrderAction } from "@/lib/domain/order-actions";
import { DEMO_CATALOG } from "@/lib/domain/demo-catalog";
import { asciiDigits, inScript, LANGUAGE_INFO, REPLY_STYLES, resolveReplyStyle, VOICE_LANGUAGES } from "@/lib/domain/languages";
import { buildVoiceContext, catalogKeyterms, isGrounded, planActions, type Interpretation, type Proposal } from "@/lib/domain/voice-interpretation";
import { composeReply } from "@/lib/domain/voice-reply";
import { orderActionSchema, interpretationSchema } from "@/lib/validation/schemas";
import type { Actor, DraftState } from "@/lib/domain/types";

const helper: Actor = { uid: "h", role: "HELPER", displayName: "Rahul" };
const owner: Actor = { uid: "o", role: "OWNER", displayName: "Ramesh" };
const empty = (): DraftState => ({ items: [], history: [] });
let seq = 0;

const P = (p: Partial<Proposal>): Proposal => ({ op: "add", said: null, products: [], line: null, option: null, quantity: null, unit: null, pack_value: null, pack_unit: null, price_rupees: null, price_kind: null, ...p });
const key = (name: string, transcript = "") => [...buildVoiceContext("order", [], DEMO_CATALOG, transcript).families].find(([, g]) => g[0].name === name)![0];

/** One turn exactly as the server runs it, minus the network and the database. */
function turn(state: DraftState, transcript: string, actions: Partial<Proposal>[], opts: { cutOff?: string; clipped?: boolean; actor?: Actor; mode?: "order" | "receipt" } = {}) {
  const mode = opts.mode ?? "order";
  const ctx = buildVoiceContext(mode, state.items, DEMO_CATALOG, transcript);
  const interpretation: Interpretation = { actions: actions.map(P), cut_off: Boolean(opts.cutOff), cut_off_text: opts.cutOff ?? null };
  const plan = planActions(interpretation, ctx, DEMO_CATALOG, transcript, opts.clipped);
  const parsed = plan.actions.map((a) => orderActionSchema.parse(a)) as OrderAction[];
  const out = applyOrderActions(state, parsed, { catalog: DEMO_CATALOG, actor: opts.actor ?? helper, actionId: `t${seq++}`, reviewAllowed: false, mode, pricesNeedApproval: true });
  return { ...out, plan };
}
const undo = (state: DraftState) => applyOrderActions(state, [{ type: "undo" }], { catalog: DEMO_CATALOG, actor: helper, actionId: `u${seq++}`, reviewAllowed: false });
const rice = () => ({ said: "चावल", products: [key("Rice")], quantity: 0.5, unit: "kg" as const });
const maggi = () => ({ said: "Maggi", products: [key("Maggi Masala Noodles")], quantity: 2, unit: "packet" as const });

describe("acceptance scenario: ₹140 → ₹120", () => {
  const first = turn(empty(), "आधा किलो loose चावल … और 2 packet Maggi", [rice(), maggi()]);

  it("adds rice, keeps Maggi open and asks which pack instead of guessing", () => {
    expect(first.state.items).toHaveLength(2);
    expect(first.state.items[0]).toMatchObject({ productId: "rice-loose", quantityBaseUnits: 500, unresolved: null });
    expect(first.state.items[1].unresolved?.reason).toBe("MULTIPLE_VARIANTS");
    expect(first.state.items[1].unresolved?.candidates.map((c) => [c.variant, c.sellingPricePaise])).toEqual([["35 g", 1000], ["70 g", 2000]]);
    expect(first.result.current_total_paise).toBe(10_000);
  });

  it("₹20 by voice, then one packet in English; undo restores without duplicating a line", () => {
    const chosen = turn(first.state, "20 रुपये वाली", [{ op: "choose", said: "20 रुपये वाली", line: "L2", option: "B" }]);
    expect(chosen.result.current_total_paise).toBe(14_000);
    expect(chosen.result.changes).toMatchObject([{ kind: "resolved", productId: "maggi-70g", toBaseUnits: 2 }]);

    const fixed = turn(chosen.state, "sorry, make it just one packet", [{ op: "set_quantity", said: "one packet", line: "L2", quantity: 1, unit: "packet" }]);
    expect(fixed.result).toMatchObject({ previous_total_paise: 14_000, current_total_paise: 12_000 });
    expect(fixed.result.changes).toMatchObject([{ kind: "updated", fromBaseUnits: 2, toBaseUnits: 1 }]);
    expect(fixed.state.items.map((l) => [l.productId, l.quantityBaseUnits])).toEqual([["rice-loose", 500], ["maggi-70g", 1]]);

    const back = undo(fixed.state);
    expect(back.result.current_total_paise).toBe(14_000);
    expect(back.state.items).toHaveLength(2);

    const removed = turn(fixed.state, "Maggi हटा दो", [{ op: "remove", said: "Maggi", line: "L2" }]);
    expect(removed.state.items.map((l) => l.productId)).toEqual(["rice-loose"]);
    expect(undo(removed.state).state.items).toHaveLength(2);
  });

  it("the same answer can choose a pack and change the count", () => {
    const out = turn(first.state, "the 20 rupee one, only one", [
      { op: "choose", said: "the 20 rupee one", line: "L2", option: "B" },
      { op: "set_quantity", said: "only one", line: "L2", quantity: 1, unit: "packet" },
    ]);
    expect(out.result.current_total_paise).toBe(12_000);
  });
});

describe("the model proposes, the transcript decides", () => {
  it("drops a pack size or price nobody said, so the question is still asked", () => {
    for (const guess of [{ pack_value: 70, pack_unit: "g" as const }, { price_rupees: 20, price_kind: "pack_price" as const }]) {
      expect(turn(empty(), "2 packet Maggi", [{ ...maggi(), ...guess }]).state.items[0].unresolved?.reason).toBe("MULTIPLE_VARIANTS");
    }
    expect(turn(empty(), "2 packet 70 gram Maggi", [{ ...maggi(), pack_value: 70, pack_unit: "g" }]).state.items[0].productId).toBe("maggi-70g");
    expect(turn(empty(), "आधा लीटर दूध", [{ said: "दूध", products: [key("Amul Taaza Milk")], quantity: 1, unit: "packet", pack_value: 500, pack_unit: "ml" }]).state.items[0].productId).toBe("amul-taaza-500ml");
  });
  it("withholds a product that is not in the speech", () => {
    const out = turn(empty(), "2 packet Maggi", [maggi(), { said: "Pepsi", products: [key("Pepsi")], quantity: 1, unit: "bottle" }]);
    expect(out.state.items).toHaveLength(1);
    expect(out.plan.withheld).toEqual([{ text: "Pepsi", reason: "not_heard" }]);
  });
  it("accepts native-script words in any language through the catalog key", () => {
    const out = turn(empty(), "அரை கிலோ அரிசி", [{ said: "அரிசி", products: [key("Rice")], quantity: 0.5, unit: "kg" }]);
    expect(out.state.items[0]).toMatchObject({ productId: "rice-loose", quantityBaseUnits: 500, query: "அரிசி" });
  });
  it("uses the shop's own alias over the model's pick and keeps generic words ambiguous", () => {
    expect(turn(empty(), "आधा किलो दाल", [{ said: "दाल", products: [key("Moong Dal")], quantity: 0.5, unit: "kg" }]).state.items[0].productId).toBe("toor-dal");
    const chips = turn(empty(), "एक chips", [{ said: "chips", products: [key("Lay's Classic Salted")], quantity: 1, unit: "packet" }]).state.items[0];
    expect(new Set(chips.unresolved?.candidates.map((c) => c.name)).size).toBe(2);
  });
  it("keeps an unknown product for review and never invents a match", () => {
    expect(turn(empty(), "एक paneer", [{ said: "paneer", quantity: 1 }]).state.items[0].unresolved?.reason).toBe("UNKNOWN_PRODUCT");
  });
  it("ignores lines, options and catalog keys that do not exist", () => {
    const out = turn(empty(), "L9 हटा दो", [{ op: "remove", line: "L9" }, { op: "choose", line: "L4", option: "F" }, { op: "set_quantity", line: "L7", quantity: 3 }]);
    expect(out.plan.actions).toEqual([]);
    expect(turn(empty(), "2 Maggi", [{ said: "Maggi", products: ["c999"], quantity: 2 }]).state.items).toHaveLength(1);
  });
  it("preserves 200 kg as said and flags it", () => {
    expect(turn(empty(), "दाल 200 kg", [{ said: "दाल", products: [key("Toor Dal")], quantity: 200, unit: "kg" }]).state.items[0]).toMatchObject({ quantityBaseUnits: 200_000, unusualQuantity: { acknowledged: false } });
  });
  it("a spoken price is only ever a proposal, even from the owner", () => {
    const out = turn(empty(), "आधा किलो चावल 220 रुपये किलो", [{ ...rice(), price_rupees: 220, price_kind: "rate" }], { actor: owner });
    expect(out.state.items[0].override).toMatchObject({ status: "PENDING", proposedRatePaise: 22_000 });
    expect(out.result.current_total_paise).toBe(10_000);
  });
  it("stock receiving ignores prices", () => {
    const out = turn(empty(), "50 किलो चावल 180 रुपये किलो", [{ ...rice(), quantity: 50, price_rupees: 180, price_kind: "rate" }], { mode: "receipt", actor: owner });
    expect(out.state.items[0]).toMatchObject({ quantityBaseUnits: 50_000, override: null, unusualQuantity: null });
  });
  it("rejects malformed model output", () => {
    const ok = { actions: [P({})], cut_off: false, cut_off_text: null };
    expect(interpretationSchema.safeParse(ok).success).toBe(true);
    for (const bad of [{ op: "finalize" }, { op: "approve_override" }, { quantity: 1e9 }, { unit: "sack" }]) {
      expect(interpretationSchema.safeParse({ ...ok, actions: [{ ...P({}), ...bad }] }).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it("one mistyped key does not throw away the whole order", () => {
    const parsed = interpretationSchema.parse({ actions: [{ ...P({}), said: "दूध", products: ["t10", "rice-loose"], line: "1; drop", option: "Z" }], cut_off: false, cut_off_text: null });
    expect(parsed.actions[0]).toMatchObject({ said: "दूध", products: [], line: null, option: null });
  });
});

describe("regressions seen with the live model (25 Dec 2026)", () => {
  it("fills a quantity the model dropped from the spoken number", () => {
    const out = turn(empty(), "ढाई किलो आटा, 2 Diet Coke", [{ said: "आटा", products: [key("Atta")] }, { said: "Diet Coke", products: [key("Diet Coke")], quantity: 2, unit: "piece" }]);
    expect(out.state.items.map((l) => [l.productId, l.quantityBaseUnits])).toEqual([["atta-loose", 2500], ["diet-coke-500ml", 2]]);
  });
  it("asks about a generic word even when the model quotes the count and picks one product", () => {
    const line = turn(empty(), "एक packet biscuit", [{ said: "एक packet biscuit", products: [key("Parle-G Biscuits")], quantity: 1, unit: "piece" }]).state.items[0];
    expect(line).toMatchObject({ productId: null, query: "biscuit" });
    expect(new Set(line.unresolved?.candidates.map((c) => c.name))).toEqual(new Set(["Parle-G Biscuits", "Britannia Good Day"]));
  });
  const two = () => turn(empty(), "2 packet 70 gram Maggi", [{ ...maggi(), pack_value: 70, pack_unit: "g" }]).state;
  it.each(["Maggi 1 packet કરી દો.", "Maggi 1 packet ಮಾಡಿ.", "Maggi 1 প্যাকেট করে দাও।", "Maggi 1 packet ਕਰ ਦਿਓ।", "Maggi 1 पैकेट कर दो"])("%s means make it one, even if the model says add more", (said) => {
    const out = turn(two(), said, [{ op: "add_more", said: "Maggi", line: "L1", quantity: 1, unit: "packet" }]);
    expect(out.state.items.map((l) => l.quantityBaseUnits)).toEqual([1]);
  });
  it.each(["one more Maggi", "एक और Maggi", "আরও 1টা Maggi", "હજી 1 Maggi ઉમેરો", "ಇನ್ನೊಂದು Maggi", "1 Maggi കൂടി", "आणखी 1 Maggi", "ଆଉ 1ଟି Maggi", "1 ਹੋਰ Maggi", "இன்னொரு Maggi", "ఇంకో Maggi"])("%s adds one", (said) => {
    const out = turn(two(), said, [{ op: "add_more", said: "Maggi", line: "L1", quantity: 1, unit: "packet" }]);
    expect(out.state.items.map((l) => l.quantityBaseUnits)).toEqual([3]);
  });
  it("one more without a line key goes to the only matching line", () => {
    const out = turn(two(), "ഒരു Maggi കൂടി തരൂ.", [{ op: "add_more", said: "Maggi", products: [key("Maggi Masala Noodles")], quantity: 1, unit: "packet", pack_value: 70, pack_unit: "g" }]);
    expect(out.state.items.map((l) => l.quantityBaseUnits)).toEqual([3]);
  });
  it("ignores an impossible pack size but still questions a real one the shop lacks", () => {
    expect(turn(empty(), "एक Tata Salt", [{ said: "Tata Salt", products: [key("Tata Salt")], quantity: 1, unit: "packet", pack_value: 1, pack_unit: "g" }]).state.items[0]).toMatchObject({ productId: "tata-salt-1kg", quantityBaseUnits: 1, unresolved: null });
    expect(turn(empty(), "एक 200 gram Tata Salt", [{ said: "Tata Salt", products: [key("Tata Salt")], quantity: 1, unit: "packet", pack_value: 200, pack_unit: "g" }]).state.items[0].unresolved?.reason).toBe("UNIT_INCOMPATIBLE");
  });
  it("a count carried by a pack answer is applied to the same line", () => {
    expect(turn(two(), "Maggi 1-ଟି packet କରିଦିଅ।", [{ op: "choose", said: "Maggi 1-ଟି packet", line: "L1", quantity: 1, unit: "packet", pack_value: 70, pack_unit: "g" }]).state.items[0]).toMatchObject({ productId: "maggi-70g", quantityBaseUnits: 1 });
  });
  it("never invents an amount nobody said", () => {
    expect(turn(empty(), "थोड़ा चावल दे दो", [rice()]).state.items[0].unresolved?.reason).toBe("UNIT_MISSING");
  });
  it("does not edit a line the words do not name", () => {
    const s = turn(empty(), "1 kg चीनी", [{ said: "चीनी", products: [key("Sugar")], quantity: 1, unit: "kg" }]).state;
    const out = turn(s, "और एक Diet Coke", [{ op: "add_more", said: "Diet Coke", products: [key("Diet Coke")], line: "L1", quantity: 1, unit: "bottle" }]);
    expect(out.state.items.map((l) => [l.productId, l.quantityBaseUnits])).toEqual([["sugar-loose", 1000], ["diet-coke-500ml", 1]]);
  });
  it("keeps the spoken script as evidence", () => {
    expect(turn(empty(), "एक किलो पनीर", [{ said: "एक किलो पनीर", quantity: 1, unit: "kg" }]).state.items[0].query).toBe("पनीर");
  });
  it("a dangling count is unfinished speech, not a line", () => {
    const out = turn(empty(), "आधा किलो चावल और दो", [rice(), { op: "add_more", said: "दो", products: [key("Rice")], line: "L1", quantity: 2, unit: "kg" }]);
    expect(out.state.items.map((l) => l.productId)).toEqual(["rice-loose"]);
    expect(out.plan.withheld).toEqual([{ text: "दो", reason: "cut_off" }]);
  });
});

describe("clipped speech", () => {
  it("a recording stopped by the limit never applies its last item", () => {
    const out = turn(empty(), "आधा किलो चावल और 2 packet Mag", [rice(), { ...maggi(), said: "Mag" }], { clipped: true });
    expect(out.state.items.map((l) => l.productId)).toEqual(["rice-loose"]);
    expect(out.plan.withheld[0]).toMatchObject({ reason: "cut_off", text: "Mag" });
  });
  it("an unfinished ending is reported while finished items are kept", () => {
    const out = turn(empty(), "आधा किलो चावल और दो", [rice()], { cutOff: "और दो" });
    expect(out.state.items).toHaveLength(1);
    expect(out.plan.withheld).toEqual([{ text: "और दो", reason: "cut_off" }]);
  });
});

describe("switching packs on a finished line", () => {
  it("keeps the count on screen and drops a price proposal made for the other pack", () => {
    let s = turn(empty(), "2 packet 35 gram Maggi", [{ ...maggi(), pack_value: 35, pack_unit: "g" }]).state;
    s = applyOrderActions(s, [{ type: "update_quantity", lineId: s.items[0].lineId, quantity: 1, unit: null, mode: "INCREMENT" }], { catalog: DEMO_CATALOG, actor: helper, actionId: "m1", reviewAllowed: false }).state;
    const out = turn(s, "नहीं, 70 gram वाली", [{ op: "choose", said: "70 gram वाली", line: "L1", pack_value: 70, pack_unit: "g" }]);
    expect(out.state.items).toHaveLength(1);
    expect(out.state.items[0]).toMatchObject({ productId: "maggi-70g", quantityBaseUnits: 3, override: null });
  });
  it("answering with a pack that is already on the list adds to that line", () => {
    const s = turn(empty(), "1 packet 70 gram Maggi", [{ ...maggi(), quantity: 1, pack_value: 70, pack_unit: "g" }]).state;
    const asked = turn(s, "2 packet Maggi", [maggi()]).state;
    const out = turn(asked, "20 वाली", [{ op: "choose", said: "20 वाली", line: "L2", option: "B" }]);
    expect(out.state.items.map((l) => l.quantityBaseUnits)).toEqual([3]);
    expect(out.result.changes).toMatchObject([{ kind: "updated", fromBaseUnits: 1, toBaseUnits: 3 }]);
  });
});

describe("languages", () => {
  it("reads digits from every Indic script", () => {
    expect(["१२०", "১২০", "૧૨૦", "੧੨੦", "୧୨୦", "௧௨௦", "౧౨౦", "೧೨೦", "൧൨൦"].map(asciiDigits)).toEqual(Array(9).fill("120"));
  });
  it("follows the speaker, honours a manual choice and never substitutes Hindi", () => {
    expect(resolveReplyStyle("auto", "auto", "ta-IN", "அரிசி")).toBe("ta");
    expect(resolveReplyStyle("auto", "auto", "hi-IN", "दो packet Maggi")).toBe("hinglish");
    expect(resolveReplyStyle("auto", "auto", "hi-IN", "दो किलो चावल")).toBe("hi");
    expect(resolveReplyStyle("en", "auto", "ta-IN", "அரிசி")).toBe("en");
    expect(resolveReplyStyle("auto", "auto", "ur-IN", "آدھا کلو چاول")).toBeNull();
  });
  it("keeps the conversation's language on a very short answer, and follows a real switch", () => {
    expect(resolveReplyStyle("auto", "auto", "mr-IN", "₹20 वाढी.", "gu")).toBe("gu");
    expect(resolveReplyStyle("auto", "auto", "hi-IN", "Maggi 1 packet खरीदो।", "gu")).toBe("gu");
    expect(resolveReplyStyle("auto", "auto", "en-IN", "sorry, make it one packet", "hinglish")).toBe("en");
    expect(resolveReplyStyle("auto", "auto", "ta-IN", "அரை கிலோ அரிசி போடுங்கள்", "hi")).toBe("ta");
  });
  it("uses od-IN for Odia on the speech endpoints", () => {
    expect(LANGUAGE_INFO.od.code).toBe("od-IN");
    expect(VOICE_LANGUAGES).toHaveLength(11);
  });

  const asked = turn(empty(), "आधा किलो चावल और 2 packet Maggi", [rice(), maggi()]);
  const done = turn(asked.state, "20 वाली", [{ op: "choose", said: "20 वाली", line: "L2", option: "B" }]);
  it.each(REPLY_STYLES.map((s) => [s]))("%s: asks one question with both packs, then reads the total from the validated result", (style) => {
    const base = { style, mode: "order" as const, catalog: DEMO_CATALOG };
    const question = composeReply(asked.result, { ...base, items: asked.state.items });
    expect(question.kind).toBe("question");
    for (const n of ["35", "10", "70", "20", "500"]) expect(question.text).toContain(n);
    expect(question.text.match(/\?/g)!.length).toBeGreaterThanOrEqual(1);
    const readback = composeReply(done.result, { ...base, items: done.state.items });
    expect(readback).toMatchObject({ kind: "readback" });
    expect(readback.text).toContain("140");
    if (style !== "en") expect(inScript(readback.text, style)).toBe(true);
    expect(composeReply(null, { ...base, items: [], cutOff: true }).kind).toBe("retry");
    expect(composeReply(null, { ...base, items: [] }).text.length).toBeGreaterThan(5);
  });
  it("speaks the shop's own word for loose goods but keeps brands", () => {
    const text = composeReply(done.result, { style: "hi", mode: "order", catalog: DEMO_CATALOG, items: done.state.items }).text;
    expect(text).toBe("मैगी 2 पैकेट जोड़ दिया। कुल 140 रुपये।");
    expect(composeReply(done.result, { style: "ta", mode: "order", catalog: DEMO_CATALOG, items: done.state.items }).text).toContain("Maggi");
  });
});

describe("model context", () => {
  const ctx = buildVoiceContext("order", turn(empty(), "2 packet Maggi", [maggi()]).state.items, DEMO_CATALOG, "x");
  it("sends short keys, never ids, stock or catalog prices", () => {
    expect(ctx.catalogText).not.toMatch(/rice-loose|₹|availableStock/);
    expect(ctx.questionText).toBe("L1: which one? A = Maggi Masala Noodles 35 g, ₹10; B = Maggi Masala Noodles 70 g, ₹20");
  });
  it("keyterms stay inside Saaras limits", () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ ...DEMO_CATALOG[0], productId: `p${i}`, name: `Very long product name number ${i} `.repeat(4) }));
    const terms = catalogKeyterms([...DEMO_CATALOG, ...many], []);
    expect(terms.length).toBeLessThanOrEqual(50);
    expect(terms.every((t) => t.length <= 64)).toBe(true);
    expect(terms).toContain("Maggi Masala Noodles");
  });
  it("grounding compares by sound across scripts", () => {
    expect(isGrounded("Maggi", "दो पैकेट मैगी")).toBe(true);
    expect(isGrounded("Kurkure", "दो पैकेट मैगी")).toBe(false);
    expect(isGrounded(null, "मैगी")).toBe(false);
  });
});
