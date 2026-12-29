// The no-key practice order: same parser and cart engine as a real order, demo configuration only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_CATALOG } from "@/lib/domain/demo-catalog";
import { EMPTY_PRACTICE, PRACTICE_CORRECTION, PRACTICE_ORDER, practiceStep, practiceTurn, type PracticeState } from "@/lib/domain/practice-order";
import { getPublicConfig, resetServerConfig } from "@/lib/server/config";

const price = (id: string) => DEMO_CATALOG.find((p) => p.productId === id)!.sellingPricePaise;
const total = (s: PracticeState) => s.result!.current_total_paise;
const maggi = (s: PracticeState) => s.draft.items[1];
const choose = (s: PracticeState, productId: string) => practiceTurn(s, [{ type: "resolve_clarification", lineId: maggi(s).lineId, productId }]);

describe("the practice sentences go through the real parser and engine", () => {
  it("adds half a kilo of rice and asks which of the two Maggi packs", () => {
    const asked = practiceTurn(EMPTY_PRACTICE, PRACTICE_ORDER);
    expect(asked.draft.items[0]).toMatchObject({ productId: "rice-loose", quantityBaseUnits: 500, unresolved: null });
    expect(maggi(asked)).toMatchObject({ productId: null, spokenQuantity: 2, unresolved: { reason: "MULTIPLE_VARIANTS" } });
    expect(maggi(asked).unresolved!.candidates.map((c) => c.productId)).toEqual(["maggi-35g", "maggi-70g"]);
    expect(total(asked)).toBe(price("rice-loose") / 2);
    expect(practiceStep(asked)).toBe("choose");
  });

  it.each([
    ["maggi-70g", 140_00, 120_00],
    ["maggi-35g", 120_00, 110_00],
  ])("%s: two packets, one packet on the same line, and Undo", (productId, two, one) => {
    expect(price("rice-loose") / 2 + 2 * price(productId)).toBe(two); // the demo catalog still gives the documented totals
    const chosen = choose(practiceTurn(EMPTY_PRACTICE, PRACTICE_ORDER), productId);
    expect(total(chosen)).toBe(two);
    expect(practiceStep(chosen)).toBe("correct");

    const corrected = practiceTurn(chosen, PRACTICE_CORRECTION);
    expect(corrected.draft.items).toHaveLength(2);
    expect(maggi(corrected)).toMatchObject({ lineId: maggi(chosen).lineId, productId, quantityBaseUnits: 1 });
    expect(corrected.result!.changes).toMatchObject([{ kind: "updated", fromBaseUnits: 2, toBaseUnits: 1 }]);
    expect(total(corrected)).toBe(one);
    expect(practiceStep(corrected)).toBe("undo");

    const undone = practiceTurn(corrected, [{ type: "undo" }]);
    expect(undone.draft.items).toEqual(chosen.draft.items);
    expect(total(undone)).toBe(two);
    expect(practiceStep(undone)).toBe("done");
  });

  it("stays right when someone taps their own way, and always starts empty", () => {
    const chosen = choose(practiceTurn(EMPTY_PRACTICE, PRACTICE_ORDER), "maggi-70g");
    const more = practiceTurn(chosen, [{ type: "update_quantity", lineId: maggi(chosen).lineId, quantity: 1, unit: null, mode: "INCREMENT" }]);
    expect([maggi(more).quantityBaseUnits, practiceStep(more)]).toEqual([3, "correct"]);
    const removed = practiceTurn(more, [{ type: "remove_item", lineId: maggi(more).lineId }]);
    expect([removed.draft.items.length, practiceStep(removed)]).toEqual([1, "undo"]);
    const missed = practiceTurn(removed, [{ type: "remove_item", lineId: "gone" }]);
    expect(missed).toMatchObject({ draft: removed.draft, result: removed.result, problem: expect.stringContaining("not in this order") });
    const empty = practiceTurn(removed, [{ type: "remove_item", lineId: removed.draft.items[0].lineId }]);
    expect(practiceStep(empty)).toBe("order");
    expect(EMPTY_PRACTICE).toEqual({ draft: { items: [], history: [] }, turn: 0, result: null, heard: null, problem: null });
  });
});

describe("only the emulator demo without a voice key offers it", () => {
  const live = { APP_MODE: "live", FIREBASE_PROJECT_ID: "made-up", NEXT_PUBLIC_FIREBASE_API_KEY: "x", NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "x", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "made-up", NEXT_PUBLIC_FIREBASE_APP_ID: "x" };
  const VARS = [...Object.keys(live), "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "VOICE_PROVIDER", "SARVAM_API_KEY", "SARVAM_API_BASE_URL", "SARVAM_CHAT_MODEL"];
  beforeEach(() => VARS.forEach((v) => vi.stubEnv(v, "")));
  afterEach(() => {
    vi.unstubAllEnvs();
    resetServerConfig();
  });
  it.each<[string, Record<string, string>, boolean, number]>([
    ["demo, no key", {}, true, 0],
    ["demo, free voice chosen", { APP_MODE: "demo", VOICE_PROVIDER: "browser" }, true, 0],
    ["demo with Sarvam voice", { VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "k" }, false, 0],
    ["demo with scripted voice", { VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "k", SARVAM_API_BASE_URL: "http://127.0.0.1:4010" }, false, 0],
    ["demo with a broken voice setting", { VOICE_PROVIDER: "sarvam" }, false, 1],
    ["demo pointed at a real project", { FIREBASE_PROJECT_ID: "real-shop" }, false, 1],
    ["live, no key", { ...live, VOICE_PROVIDER: "browser" }, false, 0],
    ["live with Sarvam voice", { ...live, VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "k" }, false, 0],
  ])("%s", (_, values, practice, errors) => {
    for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
    resetServerConfig();
    expect(getPublicConfig()).toMatchObject({ practice, configErrors: { length: errors } });
  });
});
