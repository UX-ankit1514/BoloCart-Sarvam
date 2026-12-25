// Core BoloCart domain types. Pure data — no Firebase imports here so the
// same types are shared by server services, the browser and unit tests.
// All money is integer paise; all quantities are integer base units
// (grams, millilitres or sellable units).

export type Role = "OWNER" | "HELPER";
export type MemberStatus = "ACTIVE" | "REVOKED";

export type BaseUnit = "g" | "ml" | "unit";
export type SellUnit = "kg" | "g" | "l" | "ml" | "piece" | "packet" | "bottle";
export type SpokenUnit = "kg" | "g" | "l" | "ml" | "piece" | "packet" | "bottle";

export type TaxMode = "NONE" | "INCLUSIVE" | "EXCLUSIVE";
export interface TaxConfiguration {
  mode: TaxMode;
  /** e.g. 500 = 5.00% */
  rateBasisPoints: number;
}

export interface PackSize {
  value: number;
  unit: "g" | "ml";
}

export interface CatalogProduct {
  productId: string;
  name: string;
  aliases: string[];
  category: string;
  variant: string | null;
  packSize: PackSize | null;
  baseUnit: BaseUnit;
  sellUnit: SellUnit;
  /** Base units contained in one sell unit (kg → 1000 g, packet → 1). */
  unitsPerSellUnit: number;
  /** Price for one sell unit. */
  sellingPricePaise: number;
  priceVersion: number;
  taxConfiguration: TaxConfiguration;
  isActive: boolean;
}

export interface Product extends CatalogProduct {
  availableStockBaseUnits: number;
  lowStockThresholdBaseUnits: number;
}

export type OrderStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "RETURNED_FOR_CORRECTION"
  | "FINALIZED"
  | "CANCELLED"
  | "VOIDED";

export type OverrideKind = "UNIT_RATE" | "LINE_TOTAL";
export type OverrideStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface PriceOverride {
  /** Proposed rate per sell unit, in paise. */
  proposedRatePaise: number;
  kind: OverrideKind;
  /** For LINE_TOTAL proposals: the spoken total for the line. */
  spokenAmountPaise: number | null;
  status: OverrideStatus;
  proposedBy: string;
  decidedBy: string | null;
  /** lineRev the decision applies to; a later quantity/product change resets it. */
  lineRev: number;
}

export type UnresolvedReason =
  | "UNKNOWN_PRODUCT"
  | "MULTIPLE_VARIANTS"
  | "UNIT_INCOMPATIBLE"
  | "UNIT_MISSING"
  | "INVALID_QUANTITY";

export interface Candidate {
  productId: string;
  label: string;
  /** Absent on orders saved before December 2026; fall back to `label`. */
  name?: string;
  variant?: string | null;
  sellingPricePaise: number;
  sellUnit: SellUnit;
}

export interface OrderLine {
  lineId: string;
  /** What was spoken or typed for the product (preserved evidence). */
  query: string;
  productId: string | null;
  productName: string | null;
  variant: string | null;
  baseUnit: BaseUnit | null;
  sellUnit: SellUnit | null;
  unitsPerSellUnit: number | null;
  /** Resolved quantity in the product's base unit (0 while unresolved). */
  quantityBaseUnits: number;
  spokenQuantity: number | null;
  spokenUnit: SpokenUnit | null;
  catalogRatePaise: number | null;
  priceVersionAtAdd: number | null;
  override: PriceOverride | null;
  unresolved: { reason: UnresolvedReason; candidates: Candidate[] } | null;
  unusualQuantity: { acknowledged: boolean } | null;
  lineRev: number;
}

export interface HistoryEntry {
  actionId: string;
  items: OrderLine[];
}

export interface DraftState {
  items: OrderLine[];
  history: HistoryEntry[];
}

export type PaymentMethod = "CASH" | "UPI" | "OTHER";
export type PaymentStatus = "RECEIVED" | "PENDING";

export type MovementType =
  | "OPENING_STOCK"
  | "STOCK_RECEIVED"
  | "SALE"
  | "SALE_RETURN"
  | "WASTAGE"
  | "ADJUSTMENT";

export interface Actor {
  uid: string;
  role: Role;
  displayName: string;
}
