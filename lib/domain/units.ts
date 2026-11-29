// Unit normalization: spoken quantity + unit → integer base units for a product.
import type { BaseUnit, CatalogProduct, PackSize, SellUnit, SpokenUnit, UnresolvedReason } from "./types";

export const SELL_UNIT_LABEL: Record<SellUnit, string> = {
  kg: "kg",
  g: "g",
  l: "L",
  ml: "ml",
  piece: "pc",
  packet: "packet",
  bottle: "bottle",
};

export function isMeasureUnit(unit: SpokenUnit | null | undefined): unit is "kg" | "g" | "l" | "ml" {
  return unit === "kg" || unit === "g" || unit === "l" || unit === "ml";
}

export function isCountUnit(unit: SpokenUnit | null | undefined): boolean {
  return unit === "piece" || unit === "packet" || unit === "bottle";
}

/** Convert a measured amount to grams or millilitres. Returns null for count units. */
export function measureToBase(quantity: number, unit: SpokenUnit): { value: number; base: "g" | "ml" } | null {
  switch (unit) {
    case "kg":
      return { value: quantity * 1000, base: "g" };
    case "g":
      return { value: quantity, base: "g" };
    case "l":
      return { value: quantity * 1000, base: "ml" };
    case "ml":
      return { value: quantity, base: "ml" };
    default:
      return null;
  }
}

export type QuantityResult =
  | { ok: true; quantityBaseUnits: number }
  | { ok: false; reason: UnresolvedReason; message: string };

/**
 * Normalize a spoken/typed quantity for a specific product.
 * - Loose goods (g/ml base): require a compatible measure unit. A bare number is
 *   ambiguous ("do dal") so it is reported as UNIT_MISSING.
 * - Packaged goods (unit base): count of sellable units. A measure unit is a
 *   pack-size statement and must equal the product's pack size.
 */
export function normalizeQuantity(
  product: Pick<CatalogProduct, "baseUnit" | "packSize" | "sellUnit" | "unitsPerSellUnit">,
  quantity: number | null,
  unit: SpokenUnit | null,
  explicitCount: number | null = null,
): QuantityResult {
  if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0)) {
    return { ok: false, reason: "INVALID_QUANTITY", message: "Quantity must be greater than zero" };
  }

  if (product.baseUnit === "unit") {
    if (isMeasureUnit(unit)) {
      // e.g. "Maggi 0.5 kg" — a size statement, valid only if it matches this pack.
      const measured = quantity === null ? null : measureToBase(quantity, unit);
      if (!measured || !product.packSize || !packSizeEquals(product.packSize, { value: measured.value, unit: measured.base })) {
        return { ok: false, reason: "UNIT_INCOMPATIBLE", message: "Spoken size does not match this pack" };
      }
      const count = explicitCount ?? 1;
      return Number.isInteger(count) && count > 0
        ? { ok: true, quantityBaseUnits: count }
        : { ok: false, reason: "INVALID_QUANTITY", message: "Pack count must be a whole number" };
    }
    const count = quantity ?? explicitCount ?? 1;
    if (!Number.isInteger(count)) {
      return { ok: false, reason: "INVALID_QUANTITY", message: "Packaged items must be whole numbers" };
    }
    return { ok: true, quantityBaseUnits: count };
  }

  // Loose goods measured in g or ml.
  if (quantity === null) {
    return { ok: false, reason: "UNIT_MISSING", message: "Say or enter how much (e.g. 500 g)" };
  }
  if (!unit || isCountUnit(unit)) {
    if (unit === null && (product.sellUnit === "kg" || product.sellUnit === "l")) {
      return { ok: false, reason: "UNIT_MISSING", message: "Say or enter the measurement unit" };
    }
    return { ok: false, reason: "UNIT_INCOMPATIBLE", message: "This item is sold by weight or volume" };
  }
  const measured = measureToBase(quantity, unit);
  if (!measured || measured.base !== product.baseUnit) {
    return { ok: false, reason: "UNIT_INCOMPATIBLE", message: `This item is measured in ${product.baseUnit}` };
  }
  const rounded = Math.round(measured.value);
  if (rounded <= 0) return { ok: false, reason: "INVALID_QUANTITY", message: "Quantity too small" };
  return { ok: true, quantityBaseUnits: rounded };
}

export function packSizeEquals(a: PackSize, b: PackSize): boolean {
  return a.unit === b.unit && Math.abs(a.value - b.value) < 0.0001;
}

/** Human display for a base-unit quantity, e.g. 500 g, 1.5 kg, 2 packets. */
export function formatQuantity(quantityBaseUnits: number, baseUnit: BaseUnit | null, sellUnit: SellUnit | null): string {
  if (baseUnit === "g") {
    return quantityBaseUnits >= 1000 ? `${trim(quantityBaseUnits / 1000)} kg` : `${quantityBaseUnits} g`;
  }
  if (baseUnit === "ml") {
    return quantityBaseUnits >= 1000 ? `${trim(quantityBaseUnits / 1000)} L` : `${quantityBaseUnits} ml`;
  }
  const label = sellUnit && sellUnit !== "kg" && sellUnit !== "g" && sellUnit !== "l" && sellUnit !== "ml" ? sellUnit : "unit";
  return `${quantityBaseUnits} ${label}${quantityBaseUnits === 1 ? "" : "s"}`;
}

export function formatRate(ratePaise: number, sellUnit: SellUnit | null): string {
  const rupees = ratePaise % 100 === 0 ? String(ratePaise / 100) : (ratePaise / 100).toFixed(2);
  return `₹${rupees}/${sellUnit ? SELL_UNIT_LABEL[sellUnit] : "unit"}`;
}

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

/** Thresholds above which a line needs explicit confirmation (e.g. "dal 200 kg"). */
export const UNUSUAL_LIMITS = {
  g: 25_000,
  ml: 25_000,
  unit: 50,
} as const;

/** Hard upper bounds — anything larger is rejected as invalid input. */
export const MAX_QUANTITY = {
  g: 2_000_000,
  ml: 2_000_000,
  unit: 10_000,
} as const;

export function isUnusualQuantity(quantityBaseUnits: number, baseUnit: BaseUnit): boolean {
  return quantityBaseUnits > UNUSUAL_LIMITS[baseUnit];
}
