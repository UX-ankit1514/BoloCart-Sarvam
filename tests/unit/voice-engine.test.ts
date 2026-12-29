// Demo parser + action engine against the PRD §12 / README utterances.
import { describe, expect, it } from "vitest";
import { parseTranscript } from "@/lib/domain/voice-parser";
import { applyOrderActions, type OrderAction } from "@/lib/domain/order-actions";
import { matchProduct } from "@/lib/domain/catalog-match";
import { DEMO_CATALOG } from "@/lib/domain/demo-catalog";
import { transliterate } from "@/lib/domain/text";
import type { Actor, DraftState } from "@/lib/domain/types";

const helper: Actor = { uid: "helper-1", role: "HELPER", displayName: "Rahul" };
const owner: Actor = { uid: "owner-1", role: "OWNER", displayName: "Ramesh" };
let seq = 0;

function run(state: DraftState, text: string, actor: Actor = helper, reviewAllowed = false) {
  const parsed = parseTranscript(text);
  return apply(state, parsed.actions, actor, reviewAllowed);
}
function apply(state: DraftState, actions: OrderAction[], actor: Actor = helper, reviewAllowed = false) {
  return applyOrderActions(state, actions, { catalog: DEMO_CATALOG, actor, actionId: `a${seq++}`, reviewAllowed });
}
const empty = (): DraftState => ({ items: [], history: [] });
const byProduct = (s: DraftState, id: string) => s.items.find((l) => l.productId === id);

describe("catalog matching", () => {
  it("resolves aliases and spelling variants", () => {
    for (const q of ["chawal", "chaawal", "चावल", "rice"]) {
      const m = matchProduct(q, DEMO_CATALOG);
      expect(m.kind, q).toBe("resolved");
      if (m.kind === "resolved") expect(m.product.productId).toBe("rice-loose");
    }
    const atta = matchProduct("aata", DEMO_CATALOG);
    expect(atta.kind === "resolved" && atta.product.productId).toBe("atta-loose");
  });
  it("reports multiple variants for Maggi and narrows with hints", () => {
    expect(matchProduct("maggi", DEMO_CATALOG).kind).toBe("ambiguous");
    const m = matchProduct("maggi", DEMO_CATALOG, { packSize: { value: 70, unit: "g" } });
    expect(m.kind === "resolved" && m.product.productId).toBe("maggi-70g");
    const p = matchProduct("maggi", DEMO_CATALOG, { pricePaise: 1000 });
    expect(p.kind === "resolved" && p.product.productId).toBe("maggi-35g");
  });
  it("never invents an unknown product", () => {
    expect(matchProduct("paneer tikka", DEMO_CATALOG).kind).toBe("none");
  });
  it("transliterates Devanagari", () => {
    expect(transliterate("आधा किलो चावल")).toBe("aadhaa kilo chaaval");
  });
});

describe("README example order", () => {
  it("builds 500 g atta, two 70 g Maggi and one Diet Coke", () => {
    const out = run(empty(), "Ek kilo atta, do packet 70 gram wali Maggi, aur ek Diet Coke. Atta aadha kilo kar do.");
    const s = out.state;
    expect(byProduct(s, "atta-loose")?.quantityBaseUnits).toBe(500);
    expect(byProduct(s, "maggi-70g")?.quantityBaseUnits).toBe(2);
    expect(byProduct(s, "diet-coke-500ml")?.quantityBaseUnits).toBe(1);
    expect(s.items).toHaveLength(3);
    expect(s.items.every((l) => !l.unresolved)).toBe(true);
    // 0.5 × 60 + 2 × 20 + 50 = 120
    expect(out.result.current_total_paise).toBe(12_000);
  });
});

describe("words that used to hide a product or its count", () => {
  const cart = (said: string) => run(empty(), said).state.items.map((l) => [l.productId, l.quantityBaseUnits]);
  it("the brand Tata is not read as tatha (and)", () => {
    expect(cart("3 Tata Salt")).toEqual([["tata-salt-1kg", 3]]);
    expect(cart("2 टाटा नमक")).toEqual([["tata-salt-1kg", 2]]);
    expect(cart("2 Diet Coke aur 1 Tata Salt")).toEqual([["diet-coke-500ml", 2], ["tata-salt-1kg", 1]]);
  });
  it("tatha still joins two items, in both scripts", () => {
    for (const said of ["2 Diet Coke tatha 1 kilo chawal", "2 Diet Coke तथा 1 किलो चावल"]) expect(cart(said), said).toEqual([["diet-coke-500ml", 2], ["rice-loose", 1000]]);
  });
  it("loose says how it is sold: the README's first example, typed", () => {
    let state = run(empty(), "आधा किलो loose चावल … और दो packet Maggi").state;
    expect(byProduct(state, "rice-loose")?.quantityBaseUnits).toBe(500);
    state = run(state, "बीस रुपये वाली").state;
    expect(run(state, "Sorry, make the Maggi just one packet").result).toMatchObject({ previous_total_paise: 14_000, current_total_paise: 12_000 });
    expect(cart("aadha kilo loose chawal")).toEqual([["rice-loose", 500]]);
  });
});

describe("PRD FR-VOICE-03 commands", () => {
  it("multi-item Hinglish with ambiguous Maggi kept for clarification", () => {
    const out = run(empty(), "Aadha kilo cheeni, aadha kilo aata, ek Diet Coke aur do packet Maggi.");
    expect(byProduct(out.state, "sugar-loose")?.quantityBaseUnits).toBe(500);
    expect(byProduct(out.state, "atta-loose")?.quantityBaseUnits).toBe(500);
    expect(byProduct(out.state, "diet-coke-500ml")?.quantityBaseUnits).toBe(1);
    const maggi = out.state.items.find((l) => l.query.toLowerCase().includes("maggi"));
    expect(maggi?.unresolved?.reason).toBe("MULTIPLE_VARIANTS");
    expect(out.result.status).toBe("partial_success");

    // "20 rupaye wala" resolves the pending Maggi line with the spoken 2 packets
    const next = run(out.state, "20 rupaye wala");
    expect(byProduct(next.state, "maggi-70g")?.quantityBaseUnits).toBe(2);
    expect(next.state.items.some((l) => l.unresolved)).toBe(false);
  });

  it("spoken rate matching the catalog creates no override", () => {
    const out = run(empty(), "Aadha kilo dal, sau rupaye kilo.");
    const dal = byProduct(out.state, "toor-dal");
    expect(dal?.quantityBaseUnits).toBe(500);
    expect(dal?.override).toBeNull();
  });

  it("spoken rate differing from the catalog becomes a pending override", () => {
    const out = run(empty(), "Aadha kilo chawal, 220 rupaye kilo");
    const rice = byProduct(out.state, "rice-loose");
    expect(rice?.override).toMatchObject({ proposedRatePaise: 22_000, status: "PENDING", kind: "UNIT_RATE" });
    // catalog price still used for the estimate
    expect(out.result.current_total_paise).toBe(10_000);
  });

  it("'X jo N rupaye … hai' price phrasing (Roman and Devanagari) keeps the product", () => {
    for (const text of ["1 kilo aata jo 60 rupaye kilo hai", "1 किलो आटा जो 60 रुपया किलो है।"]) {
      const atta = byProduct(run(empty(), text).state, "atta-loose");
      expect(atta?.quantityBaseUnits, text).toBe(1000);
      expect(atta?.override, text).toBeNull(); // 60/kg is the catalog rate
    }
    // "jo" no longer hides the product: Maggi is found (then asks which pack, as "ka" is not a variant hint)…
    const ka = run(empty(), "ek packet Maggi jo 10 rupaye ka hai");
    expect(ka.state.items[0]?.unresolved?.reason).toBe("MULTIPLE_VARIANTS");
    // …and "wala" picks the ₹10 pack directly.
    expect(byProduct(run(empty(), "ek packet Maggi jo 10 rupaye wala hai").state, "maggi-35g")?.quantityBaseUnits).toBe(1);
  });

  it("one dictated flow with two items adds both (half litre doodh + butter packet)", () => {
    const out = run(empty(), "half litre doodh, 1 packet butter");
    expect(byProduct(out.state, "amul-taaza-500ml")?.quantityBaseUnits).toBe(1);
    expect(byProduct(out.state, "amul-butter-100g")?.quantityBaseUnits).toBe(1);
    expect(out.state.items).toHaveLength(2);
  });

  it("500 gram chawal add karo", () => {
    const out = run(empty(), "500 gram chawal add karo.");
    expect(byProduct(out.state, "rice-loose")?.quantityBaseUnits).toBe(500);
  });

  it("ek aur Kurkure increments the existing line", () => {
    let s = apply(empty(), [{ type: "add_product", productId: "kurkure-40g", quantity: 1, unit: null }]).state;
    s = run(s, "Ek aur Kurkure add kar do.").state;
    expect(byProduct(s, "kurkure-40g")?.quantityBaseUnits).toBe(2);
  });

  it("Nahi, do Maggi nahi, ek Maggi sets the quantity", () => {
    let s = apply(empty(), [{ type: "add_product", productId: "maggi-35g", quantity: 2, unit: null }]).state;
    s = run(s, "Nahi, do Maggi nahi, ek Maggi.").state;
    expect(byProduct(s, "maggi-35g")?.quantityBaseUnits).toBe(1);
  });

  it("Chawal hata do removes the line", () => {
    let s = run(empty(), "aadha kilo chawal aur ek Diet Coke").state;
    s = run(s, "Chawal hata do.").state;
    expect(byProduct(s, "rice-loose")).toBeUndefined();
    expect(byProduct(s, "diet-coke-500ml")).toBeDefined();
  });

  it("Total kitna hua is a read-only summary", () => {
    const s = run(empty(), "ek Diet Coke").state;
    const parsed = parseTranscript("Total kitna hua?");
    expect(parsed.intent).toBe("summary");
    const out = apply(s, parsed.actions);
    expect(out.changed).toBe(false);
    expect(out.result.current_total_paise).toBe(5_000);
  });

  it("one kilo atta … actually half a kilo updates the same line", () => {
    const out = run(empty(), "One kilo atta … actually half a kilo");
    expect(out.state.items).toHaveLength(1);
    expect(byProduct(out.state, "atta-loose")?.quantityBaseUnits).toBe(500);
  });

  it("Dal 200 kg is preserved and flagged as unusual", () => {
    const out = run(empty(), "Dal 200 kg");
    const dal = byProduct(out.state, "toor-dal");
    expect(dal?.quantityBaseUnits).toBe(200_000);
    expect(dal?.unusualQuantity).toEqual({ acknowledged: false });
  });

  it("Maggi 0.5 kg asks for a variant", () => {
    const out = run(empty(), "Maggi 0.5 kg");
    expect(out.state.items[0].unresolved?.reason).toBe("UNIT_INCOMPATIBLE");
    expect(out.state.items[0].unresolved?.candidates.length).toBeGreaterThan(1);
  });

  it("two 500 ml Pepsi bottles = two units of the 500 ml SKU", () => {
    const out = run(empty(), "two 500 ml Pepsi bottles");
    expect(byProduct(out.state, "pepsi-500ml")?.quantityBaseUnits).toBe(2);
  });

  it("Devanagari: आधा किलो चावल और एक डाइट कोक", () => {
    const out = run(empty(), "आधा किलो चावल और एक डाइट कोक");
    expect(byProduct(out.state, "rice-loose")?.quantityBaseUnits).toBe(500);
    expect(byProduct(out.state, "diet-coke-500ml")?.quantityBaseUnits).toBe(1);
  });

  it("ek paav chana dal = 250 g", () => {
    const out = run(empty(), "ek paav chana dal");
    expect(byProduct(out.state, "chana-dal")?.quantityBaseUnits).toBe(250);
  });

  it("bare product answer resolves a pending clarification", () => {
    let s = run(empty(), "do packet Maggi").state;
    s = run(s, "70 gram wali").state;
    expect(byProduct(s, "maggi-70g")?.quantityBaseUnits).toBe(2);
  });

  it("undo restores the previous draft", () => {
    let s = run(empty(), "ek Diet Coke").state;
    s = run(s, "aadha kilo chawal").state;
    expect(s.items).toHaveLength(2);
    s = apply(s, [{ type: "undo" }]).state;
    expect(s.items).toHaveLength(1);
  });

  it("inventory receipt phrasing parses quantities", () => {
    const parsed = parseTranscript("Aaj 50 kilo cheeni, 20 kilo aata aur 30 packet Kurkure aaye hain.");
    const add = parsed.actions.find((a) => a.type === "add_items");
    expect(add && add.type === "add_items" && add.items.map((i) => [i.product_query, i.quantity, i.unit])).toEqual([
      ["cheeni", 50, "kg"],
      ["aata", 20, "kg"],
      ["kurkure", 30, "packet"],
    ]);
  });
});

describe("permissions in the engine", () => {
  it("helpers cannot approve overrides", () => {
    const s = run(empty(), "Aadha kilo chawal, 220 rupaye kilo").state;
    const line = byProduct(s, "rice-loose")!;
    const out = apply(s, [{ type: "approve_override", lineId: line.lineId }], helper, true);
    expect(out.result.errors[0]?.code).toBe("FORBIDDEN");
    expect(byProduct(out.state, "rice-loose")?.override?.status).toBe("PENDING");
  });
  it("owner approval is invalidated when quantity changes", () => {
    let s = run(empty(), "Aadha kilo chawal, 220 rupaye kilo").state;
    const line = byProduct(s, "rice-loose")!;
    s = apply(s, [{ type: "approve_override", lineId: line.lineId }], owner, true).state;
    expect(byProduct(s, "rice-loose")?.override?.status).toBe("APPROVED");
    s = apply(s, [{ type: "update_quantity", lineId: line.lineId, quantity: 1, unit: "kg", mode: "SET" }], owner, true).state;
    expect(byProduct(s, "rice-loose")?.override?.status).toBe("PENDING");
  });
});
