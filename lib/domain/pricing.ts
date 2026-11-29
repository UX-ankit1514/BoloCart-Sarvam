// Deterministic bill calculation. AI never does arithmetic; this module does.
import { mulDivRound } from "./money";
import type { OrderLine, TaxConfiguration } from "./types";

/** Line amount = round_half_up(quantityBaseUnits × ratePaise / unitsPerSellUnit). */
export function lineAmountPaise(quantityBaseUnits: number, ratePaise: number, unitsPerSellUnit: number): number {
  if (quantityBaseUnits < 0 || ratePaise < 0) throw new Error("negative quantity or rate");
  if (unitsPerSellUnit <= 0) throw new Error("unitsPerSellUnit must be positive");
  return mulDivRound(quantityBaseUnits, ratePaise, unitsPerSellUnit);
}

export interface LineTax {
  taxPaise: number;
  /** Amount to add to the line (only for tax-exclusive pricing). */
  addedPaise: number;
}

export function computeLineTax(amountPaise: number, tax: TaxConfiguration | null | undefined, taxEnabled: boolean): LineTax {
  if (!taxEnabled || !tax || tax.mode === "NONE" || tax.rateBasisPoints <= 0) return { taxPaise: 0, addedPaise: 0 };
  if (tax.mode === "INCLUSIVE") {
    // Extract tax already contained in the price; never add it twice.
    return { taxPaise: mulDivRound(amountPaise, tax.rateBasisPoints, 10_000 + tax.rateBasisPoints), addedPaise: 0 };
  }
  const added = mulDivRound(amountPaise, tax.rateBasisPoints, 10_000);
  return { taxPaise: added, addedPaise: added };
}

export interface PricedLine {
  lineId: string;
  ratePaise: number;
  amountPaise: number;
  taxPaise: number;
  addedTaxPaise: number;
  usesOverride: boolean;
}

export interface BillTotals {
  lines: PricedLine[];
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
}

export interface PricingInput {
  line: OrderLine;
  /** Current catalog rate per sell unit (paise). */
  catalogRatePaise: number;
  unitsPerSellUnit: number;
  tax: TaxConfiguration | null;
}

/** Effective rate for a line: an APPROVED override for this line revision, else the catalog rate. */
export function effectiveLine(input: PricingInput): { ratePaise: number; amountPaise: number; usesOverride: boolean } {
  const { line, catalogRatePaise, unitsPerSellUnit } = input;
  const ov = line.override;
  if (ov && ov.status === "APPROVED" && ov.lineRev === line.lineRev) {
    if (ov.kind === "LINE_TOTAL" && ov.spokenAmountPaise !== null) {
      return { ratePaise: ov.proposedRatePaise, amountPaise: ov.spokenAmountPaise, usesOverride: true };
    }
    return {
      ratePaise: ov.proposedRatePaise,
      amountPaise: lineAmountPaise(line.quantityBaseUnits, ov.proposedRatePaise, unitsPerSellUnit),
      usesOverride: true,
    };
  }
  return {
    ratePaise: catalogRatePaise,
    amountPaise: lineAmountPaise(line.quantityBaseUnits, catalogRatePaise, unitsPerSellUnit),
    usesOverride: false,
  };
}

export function computeBill(inputs: PricingInput[], opts: { taxEnabled: boolean; discountPaise: number }): BillTotals {
  if (!Number.isSafeInteger(opts.discountPaise) || opts.discountPaise < 0) throw new Error("invalid discount");
  const lines: PricedLine[] = inputs.map((input) => {
    const eff = effectiveLine(input);
    const tax = computeLineTax(eff.amountPaise, input.tax, opts.taxEnabled);
    return {
      lineId: input.line.lineId,
      ratePaise: eff.ratePaise,
      amountPaise: eff.amountPaise,
      taxPaise: tax.taxPaise,
      addedTaxPaise: tax.addedPaise,
      usesOverride: eff.usesOverride,
    };
  });
  const subtotalPaise = lines.reduce((sum, l) => sum + l.amountPaise, 0);
  const addedTax = lines.reduce((sum, l) => sum + l.addedTaxPaise, 0);
  const taxPaise = lines.reduce((sum, l) => sum + l.taxPaise, 0);
  const gross = subtotalPaise + addedTax;
  if (opts.discountPaise > gross) throw new DiscountTooLargeError(gross);
  return { lines, subtotalPaise, taxPaise, discountPaise: opts.discountPaise, totalPaise: gross - opts.discountPaise };
}

export class DiscountTooLargeError extends Error {
  constructor(public readonly maxPaise: number) {
    super("Discount is larger than the bill amount");
  }
}

/** Helper-facing estimate: resolved lines at catalog price (or approved override). */
export function estimateDraftTotal(items: OrderLine[]): number {
  let total = 0;
  for (const line of items) {
    if (!line.productId || line.unresolved || line.catalogRatePaise === null || !line.unitsPerSellUnit) continue;
    total += effectiveLine({
      line,
      catalogRatePaise: line.catalogRatePaise,
      unitsPerSellUnit: line.unitsPerSellUnit,
      tax: null,
    }).amountPaise;
  }
  return total;
}
