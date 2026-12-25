import { FieldValue, Timestamp, type DocumentData, type Transaction } from "firebase-admin/firestore";
import type { ActionBatchResult } from "@/lib/domain/order-actions";
import type { CatalogProduct, OrderLine, OrderStatus, PaymentMethod, PaymentStatus, Product, Role, HistoryEntry } from "@/lib/domain/types";
import { estimateDraftTotal } from "@/lib/domain/pricing";
import { adminDb } from "../firebase-admin";
import { istDate } from "../util";

export const storeRef = (storeId: string) => adminDb().doc(`stores/${storeId}`);
export const col = (storeId: string, name: string) => adminDb().collection(`stores/${storeId}/${name}`);

export function productFromDoc(data: DocumentData): Product {
  return {
    productId: data.productId,
    name: data.name,
    aliases: data.aliases ?? [],
    category: data.category ?? "Other",
    variant: data.variant ?? null,
    packSize: data.packSize ?? null,
    baseUnit: data.baseUnit,
    sellUnit: data.sellUnit,
    unitsPerSellUnit: data.unitsPerSellUnit,
    sellingPricePaise: data.sellingPricePaise,
    priceVersion: data.priceVersion ?? 1,
    taxConfiguration: data.taxConfiguration ?? { mode: "NONE", rateBasisPoints: 0 },
    isActive: data.isActive !== false,
    availableStockBaseUnits: data.availableStockBaseUnits ?? 0,
    lowStockThresholdBaseUnits: data.lowStockThresholdBaseUnits ?? 0,
  };
}

// Short-lived per-process catalog cache. Draft pricing is an estimate; finalize
// always re-reads products inside its transaction, so staleness cannot leak into bills.
const catalogCache = new Map<string, { at: number; products: Product[] }>();
const CATALOG_TTL_MS = 5_000;

export async function loadCatalog(storeId: string): Promise<Product[]> {
  const hit = catalogCache.get(storeId);
  if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return hit.products;
  const snap = await col(storeId, "products").get();
  const products = snap.docs.map((d) => productFromDoc(d.data()));
  catalogCache.set(storeId, { at: Date.now(), products });
  return products;
}

export function invalidateCatalog(storeId: string) {
  catalogCache.delete(storeId);
}

export function toCatalogProduct(p: Product): CatalogProduct {
  const { availableStockBaseUnits: _s, lowStockThresholdBaseUnits: _t, ...rest } = p;
  void _s;
  void _t;
  return rest;
}

export interface OrderDoc {
  orderId: string;
  storeId: string;
  orderNumber: number;
  createdBy: string;
  createdByName: string;
  createdByRole: Role;
  status: OrderStatus;
  revision: number;
  items: OrderLine[];
  history: HistoryEntry[];
  appliedActionIds: string[];
  submissionId: string | null;
  submittedAt: Timestamp | null;
  finalizedAt: Timestamp | null;
  cancelledAt: Timestamp | null;
  returnNote: string | null;
  cancelReason: string | null;
  invoiceId: string | null;
  estimatedTotalPaise: number;
  itemCount: number;
  warnings: { unresolved: number; pendingOverrides: number; unusual: number };
  lastHeard: { text: string; source: string; at: Timestamp } | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Ties an edit to a voice turn: `check` may refuse it, `commit` records the outcome, both inside the draft's transaction. */
export interface DraftBinding {
  check: (tx: Transaction) => Promise<void>;
  commit: (tx: Transaction, applied: { result: ActionBatchResult; items: OrderLine[]; revision: number }) => void;
}

export interface InvoiceItemSnapshot {
  lineId: string;
  productId: string;
  name: string;
  variant: string | null;
  quantityBaseUnits: number;
  baseUnit: string;
  sellUnit: string;
  unitsPerSellUnit: number;
  ratePaise: number;
  catalogRatePaise: number;
  amountPaise: number;
  taxPaise: number;
  taxMode: string;
  taxRateBasisPoints: number;
  priceSource: "CATALOG" | "OVERRIDE";
}

export interface InvoiceDoc {
  invoiceId: string;
  orderId: string;
  storeId: string;
  receiptNumber: string;
  receiptSeq: number;
  orderNumber: number;
  storeSnapshot: { name: string; address: string | null; contactNumber: string | null; gstin: string | null };
  itemSnapshots: InvoiceItemSnapshot[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  taxEnabled: boolean;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  finalizedBy: string;
  finalizedByName: string;
  orderCreatedBy: string;
  orderCreatedByName: string;
  businessDate: string;
  status: "ACTIVE" | "VOIDED";
  void: { reason: string; voidedBy: string; voidedAt: Timestamp; returnedItems: { productId: string; quantityBaseUnits: number }[] } | null;
  createdAt: Timestamp;
}

export function orderSummaryFields(items: OrderLine[]) {
  return {
    estimatedTotalPaise: estimateDraftTotal(items),
    itemCount: items.length,
    warnings: {
      unresolved: items.filter((l) => l.unresolved).length,
      pendingOverrides: items.filter((l) => l.override?.status === "PENDING" || (l.override?.status === "APPROVED" && l.override.lineRev !== l.lineRev)).length,
      unusual: items.filter((l) => l.unusualQuantity && !l.unusualQuantity.acknowledged).length,
    },
  };
}

export function audit(
  tx: Transaction,
  storeId: string,
  entry: { action: string; actorUid: string; actorName?: string; targetType: string; targetId: string; details?: Record<string, unknown> },
) {
  const ref = col(storeId, "auditLogs").doc();
  tx.set(ref, { eventId: ref.id, ...entry, details: entry.details ?? {}, createdAt: Timestamp.now() });
}

export function bumpUsage(tx: Transaction | null, storeId: string, counters: Record<string, number>) {
  const ref = col(storeId, "usage").doc(istDate());
  const data: Record<string, unknown> = { date: istDate(), updatedAt: Timestamp.now() };
  for (const [k, v] of Object.entries(counters)) data[k] = FieldValue.increment(v);
  if (tx) tx.set(ref, data, { merge: true });
  else void ref.set(data, { merge: true }).catch(() => undefined);
}

export const now = () => Timestamp.now();
