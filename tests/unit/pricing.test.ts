import { describe, expect, it } from "vitest";
import { computeBill, computeLineTax, DiscountTooLargeError, lineAmountPaise } from "@/lib/domain/pricing";
import { formatPaise, mulDivRound } from "@/lib/domain/money";
import { normalizeQuantity, formatQuantity } from "@/lib/domain/units";
import type { OrderLine } from "@/lib/domain/types";

// PRD §32.3 billing calculation tests
describe("PRD §32.3 billing calculations", () => {
  it("500 g at ₹100/kg = ₹50", () => {
    expect(lineAmountPaise(500, 10_000, 1000)).toBe(5_000);
  });
  it("500 g at ₹200/kg = ₹100", () => {
    expect(lineAmountPaise(500, 20_000, 1000)).toBe(10_000);
  });
  it("two products at ₹20 each = ₹40", () => {
    expect(lineAmountPaise(2, 2_000, 1)).toBe(4_000);
  });
  it("250 g at ₹80/kg = ₹20", () => {
    expect(lineAmountPaise(250, 8_000, 1000)).toBe(2_000);
  });
  it("negative quantity is rejected", () => {
    expect(() => lineAmountPaise(-1, 2_000, 1)).toThrow();
    const q = normalizeQuantity({ baseUnit: "g", packSize: null, sellUnit: "kg", unitsPerSellUnit: 1000 }, -0.5, "kg");
    expect(q.ok).toBe(false);
  });
  it("PRD FR-BILL-02 example bill totals ₹220", () => {
    const lines = [
      mkInput("dal", 500, 10_000, 1000),
      mkInput("rice", 500, 20_000, 1000),
      mkInput("coke", 1, 5_000, 1),
      mkInput("maggi", 1, 2_000, 1),
    ];
    const bill = computeBill(lines, { taxEnabled: false, discountPaise: 0 });
    expect(bill.lines.map((l) => l.amountPaise)).toEqual([5_000, 10_000, 5_000, 2_000]);
    expect(bill.totalPaise).toBe(22_000);
  });
});

describe("rounding and money", () => {
  it("rounds half up to the nearest paise", () => {
    // 333 g at ₹1.50/kg = 49.95 paise → 50
    expect(lineAmountPaise(333, 150, 1000)).toBe(50);
    expect(mulDivRound(1, 1, 2)).toBe(1);
    expect(mulDivRound(1, 1, 3)).toBe(0);
  });
  it("formats rupees", () => {
    expect(formatPaise(22_000)).toBe("₹220");
    expect(formatPaise(5_050)).toBe("₹50.50");
    expect(formatPaise(1_234_500)).toBe("₹12,345");
  });
});

describe("tax", () => {
  it("does not apply tax when disabled or NONE", () => {
    expect(computeLineTax(10_000, { mode: "EXCLUSIVE", rateBasisPoints: 500 }, false).taxPaise).toBe(0);
    expect(computeLineTax(10_000, { mode: "NONE", rateBasisPoints: 500 }, true).taxPaise).toBe(0);
  });
  it("adds exclusive tax", () => {
    expect(computeLineTax(10_000, { mode: "EXCLUSIVE", rateBasisPoints: 500 }, true)).toEqual({ taxPaise: 500, addedPaise: 500 });
  });
  it("extracts inclusive tax without adding it twice", () => {
    const t = computeLineTax(10_500, { mode: "INCLUSIVE", rateBasisPoints: 500 }, true);
    expect(t).toEqual({ taxPaise: 500, addedPaise: 0 });
    const bill = computeBill([{ ...mkInput("x", 1, 10_500, 1), tax: { mode: "INCLUSIVE", rateBasisPoints: 500 } }], {
      taxEnabled: true,
      discountPaise: 0,
    });
    expect(bill.totalPaise).toBe(10_500);
  });
  it("rejects a discount larger than the bill", () => {
    expect(() => computeBill([mkInput("x", 1, 1_000, 1)], { taxEnabled: false, discountPaise: 2_000 })).toThrow(DiscountTooLargeError);
  });
});

describe("approved overrides", () => {
  it("uses an approved per-kg override for the current line revision", () => {
    const input = mkInput("rice", 500, 20_000, 1000);
    input.line.override = {
      proposedRatePaise: 22_000,
      kind: "UNIT_RATE",
      spokenAmountPaise: null,
      status: "APPROVED",
      proposedBy: "h",
      decidedBy: "o",
      lineRev: input.line.lineRev,
    };
    expect(computeBill([input], { taxEnabled: false, discountPaise: 0 }).totalPaise).toBe(11_000);
  });
  it("ignores pending or stale approvals", () => {
    const input = mkInput("rice", 500, 20_000, 1000);
    input.line.override = {
      proposedRatePaise: 22_000,
      kind: "UNIT_RATE",
      spokenAmountPaise: null,
      status: "APPROVED",
      proposedBy: "h",
      decidedBy: "o",
      lineRev: input.line.lineRev - 1,
    };
    expect(computeBill([input], { taxEnabled: false, discountPaise: 0 }).totalPaise).toBe(10_000);
  });
});

describe("units", () => {
  const rice = { baseUnit: "g" as const, packSize: null, sellUnit: "kg" as const, unitsPerSellUnit: 1000 };
  const maggi70 = { baseUnit: "unit" as const, packSize: { value: 70, unit: "g" as const }, sellUnit: "packet" as const, unitsPerSellUnit: 1 };
  it("normalizes kilos and grams", () => {
    expect(normalizeQuantity(rice, 0.5, "kg")).toEqual({ ok: true, quantityBaseUnits: 500 });
    expect(normalizeQuantity(rice, 250, "g")).toEqual({ ok: true, quantityBaseUnits: 250 });
  });
  it("requires a unit for loose goods", () => {
    expect(normalizeQuantity(rice, 2, null)).toMatchObject({ ok: false, reason: "UNIT_MISSING" });
  });
  it("treats a matching size on a packaged good as one pack, and counts packs", () => {
    expect(normalizeQuantity(maggi70, 70, "g")).toEqual({ ok: true, quantityBaseUnits: 1 });
    expect(normalizeQuantity(maggi70, 70, "g", 2)).toEqual({ ok: true, quantityBaseUnits: 2 });
    expect(normalizeQuantity(maggi70, 0.5, "kg")).toMatchObject({ ok: false, reason: "UNIT_INCOMPATIBLE" });
    expect(normalizeQuantity(maggi70, 1.5, "packet")).toMatchObject({ ok: false, reason: "INVALID_QUANTITY" });
  });
  it("formats quantities", () => {
    expect(formatQuantity(500, "g", "kg")).toBe("500 g");
    expect(formatQuantity(149_500, "g", "kg")).toBe("149.5 kg");
    expect(formatQuantity(2, "unit", "packet")).toBe("2 packets");
  });
});

function mkInput(id: string, qty: number, rate: number, per: number) {
  const line: OrderLine = {
    lineId: id,
    query: id,
    productId: id,
    productName: id,
    variant: null,
    baseUnit: per === 1 ? "unit" : "g",
    sellUnit: per === 1 ? "packet" : "kg",
    unitsPerSellUnit: per,
    quantityBaseUnits: qty,
    spokenQuantity: null,
    spokenUnit: null,
    catalogRatePaise: rate,
    priceVersionAtAdd: 1,
    override: null,
    unresolved: null,
    unusualQuantity: null,
    lineRev: 2,
  };
  return { line, catalogRatePaise: rate, unitsPerSellUnit: per, tax: null };
}
