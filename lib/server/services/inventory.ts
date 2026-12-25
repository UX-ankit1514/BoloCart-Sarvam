// Catalog and stock. Stock only changes through ledger movements written in the
// same transaction as the balance (PRD FR-INV-*). Never negative.
import { Timestamp, type Transaction } from "firebase-admin/firestore";
import type { z } from "zod";
import type { Product, OrderLine, MovementType } from "@/lib/domain/types";
import { applyOrderActions, type OrderAction } from "@/lib/domain/order-actions";
import { adminDb } from "../firebase-admin";
import { AppError, notFound } from "../errors";
import type { MemberContext } from "../auth";
import { audit, col, invalidateCatalog, loadCatalog, productFromDoc, toCatalogProduct, type DraftBinding } from "./common";
import { unitsPerSellUnit, type adjustSchema, type productCreateSchema, type productUpdateSchema } from "@/lib/validation/schemas";

type Who = { uid: string; name: string };

export function movementDoc(
  storeId: string,
  movementId: string,
  p: { productId: string; name: string },
  type: MovementType,
  delta: number,
  previous: number,
  sourceId: string,
  reason: string,
  who: Who,
  ts: Timestamp,
) {
  return {
    movementId,
    storeId,
    productId: p.productId,
    productName: p.name,
    movementType: type,
    quantityDeltaBaseUnits: delta,
    previousStock: previous,
    remainingStock: previous + delta,
    sourceId,
    reason,
    performedBy: who.uid,
    performedByName: who.name,
    createdAt: ts,
  };
}

/** Writes a product and its OPENING_STOCK movement inside an existing transaction. */
export function createProductInTx(tx: Transaction, storeId: string, p: Product, openingStock: number, who: Who, ts: Timestamp) {
  const ref = col(storeId, "products").doc(p.productId);
  tx.set(ref, { ...p, storeId, availableStockBaseUnits: openingStock, createdAt: ts, updatedAt: ts });
  if (openingStock > 0) {
    const mid = `open_${p.productId}`;
    tx.set(col(storeId, "stockMovements").doc(mid), movementDoc(storeId, mid, p, "OPENING_STOCK", openingStock, 0, p.productId, "Opening stock", who, ts));
  }
}

export async function createProduct(ctx: MemberContext, input: z.infer<typeof productCreateSchema>) {
  const db = adminDb();
  const ref = col(ctx.storeId, "products").doc();
  const product: Product = {
    productId: ref.id,
    name: input.name,
    aliases: dedupe(input.aliases),
    category: input.category,
    variant: input.variant ?? null,
    packSize: input.baseUnit === "unit" ? input.packSize ?? null : null,
    baseUnit: input.baseUnit,
    sellUnit: input.sellUnit,
    unitsPerSellUnit: unitsPerSellUnit(input.sellUnit),
    sellingPricePaise: input.sellingPricePaise,
    priceVersion: 1,
    taxConfiguration: input.taxConfiguration,
    isActive: true,
    availableStockBaseUnits: input.openingStockBaseUnits,
    lowStockThresholdBaseUnits: input.lowStockThresholdBaseUnits,
  };
  await db.runTransaction(async (tx) => {
    const ts = Timestamp.now();
    createProductInTx(tx, ctx.storeId, product, input.openingStockBaseUnits, { uid: ctx.uid, name: ctx.displayName }, ts);
    audit(tx, ctx.storeId, {
      action: "PRODUCT_CREATED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "product",
      targetId: product.productId,
      details: { name: product.name, sellingPricePaise: product.sellingPricePaise, openingStock: input.openingStockBaseUnits },
    });
  });
  invalidateCatalog(ctx.storeId);
  return { productId: product.productId };
}

export async function updateProduct(ctx: MemberContext, productId: string, input: z.infer<typeof productUpdateSchema>) {
  const db = adminDb();
  await db.runTransaction(async (tx) => {
    const ref = col(ctx.storeId, "products").doc(productId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound("Product");
    const current = productFromDoc(snap.data()!);
    const patch: Record<string, unknown> = { updatedAt: Timestamp.now() };
    for (const [k, v] of Object.entries(input)) if (v !== undefined) patch[k] = k === "aliases" ? dedupe(v as string[]) : v;
    const priceChanged = input.sellingPricePaise !== undefined && input.sellingPricePaise !== current.sellingPricePaise;
    const taxChanged = input.taxConfiguration !== undefined && JSON.stringify(input.taxConfiguration) !== JSON.stringify(current.taxConfiguration);
    if (priceChanged || taxChanged) patch.priceVersion = current.priceVersion + 1;
    tx.update(ref, patch);
    audit(tx, ctx.storeId, {
      action: priceChanged ? "PRICE_CHANGED" : "PRODUCT_UPDATED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "product",
      targetId: productId,
      details: priceChanged ? { from: current.sellingPricePaise, to: input.sellingPricePaise } : { fields: Object.keys(input) },
    });
  });
  invalidateCatalog(ctx.storeId);
  return { ok: true };
}

const ADJUST_RULES: Record<z.infer<typeof adjustSchema>["reason"], { type: MovementType; sign: -1 | 1 | 0; label: string }> = {
  DAMAGED: { type: "WASTAGE", sign: -1, label: "Damaged" },
  WASTAGE: { type: "WASTAGE", sign: -1, label: "Wastage" },
  MISSING: { type: "ADJUSTMENT", sign: -1, label: "Missing inventory" },
  CORRECTION: { type: "ADJUSTMENT", sign: 0, label: "Manual correction" },
  RETURNED: { type: "SALE_RETURN", sign: 1, label: "Returned goods" },
};

export async function adjustStock(ctx: MemberContext, input: z.infer<typeof adjustSchema>) {
  const rule = ADJUST_RULES[input.reason];
  const delta = rule.sign === 0 ? input.deltaBaseUnits : rule.sign * Math.abs(input.deltaBaseUnits);
  const db = adminDb();
  const movementId = `adj_${input.idempotencyKey}`;
  const result = await db.runTransaction(async (tx) => {
    const ref = col(ctx.storeId, "products").doc(input.productId);
    const moveRef = col(ctx.storeId, "stockMovements").doc(movementId);
    const [snap, existing] = await Promise.all([tx.get(ref), tx.get(moveRef)]);
    if (existing.exists) return { replayed: true, remainingStock: existing.get("remainingStock") as number };
    if (!snap.exists) throw notFound("Product");
    const p = productFromDoc(snap.data()!);
    const next = p.availableStockBaseUnits + delta;
    if (next < 0) {
      throw new AppError("INSUFFICIENT_STOCK", "Adjustment would make stock negative", {
        available: p.availableStockBaseUnits,
      });
    }
    const ts = Timestamp.now();
    tx.update(ref, { availableStockBaseUnits: next, updatedAt: ts });
    const reason = input.note ? `${rule.label}: ${input.note}` : rule.label;
    tx.set(moveRef, movementDoc(ctx.storeId, movementId, p, rule.type, delta, p.availableStockBaseUnits, movementId, reason, { uid: ctx.uid, name: ctx.displayName }, ts));
    audit(tx, ctx.storeId, {
      action: "INVENTORY_ADJUSTED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "product",
      targetId: p.productId,
      details: { reason: input.reason, delta },
    });
    return { replayed: false, remainingStock: next };
  });
  invalidateCatalog(ctx.storeId);
  return result;
}

// ── Stock receipts (incoming inventory, manual or voice) ────────────────────

export interface ReceiptDoc {
  receiptId: string;
  storeId: string;
  status: "DRAFT" | "CONFIRMED";
  revision: number;
  lines: OrderLine[];
  history: { actionId: string; items: OrderLine[] }[];
  appliedActionIds: string[];
  createdBy: string;
  createdByName: string;
  lastHeard: { text: string; source: string; at: Timestamp } | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  confirmedAt: Timestamp | null;
}

const receiptRef = (storeId: string, id: string) => col(storeId, "stockReceipts").doc(id);

export async function createReceipt(ctx: MemberContext, receiptId: string) {
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ref = receiptRef(ctx.storeId, receiptId);
    const snap = await tx.get(ref);
    if (snap.exists) {
      if (snap.get("createdBy") !== ctx.uid) throw notFound("Receipt");
      return { receiptId, revision: snap.get("revision") as number, created: false };
    }
    const ts = Timestamp.now();
    const doc: ReceiptDoc = {
      receiptId,
      storeId: ctx.storeId,
      status: "DRAFT",
      revision: 1,
      lines: [],
      history: [],
      appliedActionIds: [],
      createdBy: ctx.uid,
      createdByName: ctx.displayName,
      lastHeard: null,
      createdAt: ts,
      updatedAt: ts,
      confirmedAt: null,
    };
    tx.set(ref, doc);
    return { receiptId, revision: 1, created: true };
  });
}

export async function applyReceiptActions(
  ctx: MemberContext,
  receiptId: string,
  batch: { actionId: string; expectedRevision?: number; actions: OrderAction[] },
  heard?: { text: string; source: string },
  binding?: DraftBinding,
) {
  const catalog = (await loadCatalog(ctx.storeId)).map(toCatalogProduct);
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ref = receiptRef(ctx.storeId, receiptId);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get("createdBy") !== ctx.uid) throw notFound("Receipt");
    const doc = snap.data() as ReceiptDoc;
    if (doc.status !== "DRAFT") throw new AppError("INVALID_STATE", "This stock receipt is already confirmed");
    if (doc.appliedActionIds.includes(batch.actionId)) return { receipt: doc, result: null, replayed: true, revision: doc.revision };
    await binding?.check(tx);
    if (batch.expectedRevision !== undefined && batch.expectedRevision !== doc.revision) {
      throw new AppError("REVISION_CONFLICT", "This receipt changed. Review the latest version.", { revision: doc.revision });
    }
    const forbidden = batch.actions.find((a) => a.type === "propose_rate" || a.type === "set_rate" || a.type === "approve_override" || a.type === "reject_override");
    if (forbidden) throw new AppError("VALIDATION_FAILED", "Stock receipts do not carry prices");
    const outcome = applyOrderActions({ items: doc.lines, history: doc.history }, batch.actions, {
      catalog,
      actor: ctx.actor,
      actionId: batch.actionId,
      reviewAllowed: false,
      mode: "receipt",
    });
    const next: Partial<ReceiptDoc> = {
      lines: outcome.state.items,
      history: outcome.state.history,
      appliedActionIds: [...doc.appliedActionIds, batch.actionId].slice(-50),
      revision: outcome.changed ? doc.revision + 1 : doc.revision,
      updatedAt: Timestamp.now(),
    };
    if (heard) next.lastHeard = { text: heard.text.slice(0, 300), source: heard.source, at: Timestamp.now() };
    tx.update(ref, next);
    binding?.commit(tx, { result: outcome.result, items: outcome.state.items, revision: next.revision! });
    return { receipt: { ...doc, ...next }, result: outcome.result, replayed: false, revision: next.revision! };
  });
}

export async function confirmReceipt(ctx: MemberContext, receiptId: string, expectedRevision: number) {
  const db = adminDb();
  const out = await db.runTransaction(async (tx) => {
    const ref = receiptRef(ctx.storeId, receiptId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound("Receipt");
    const doc = snap.data() as ReceiptDoc;
    if (doc.status === "CONFIRMED") return { replayed: true, receiptId, lines: doc.lines.length };
    if (doc.revision !== expectedRevision) throw new AppError("REVISION_CONFLICT", "This receipt changed. Review the latest version.", { revision: doc.revision });
    if (!doc.lines.length) throw new AppError("EMPTY_ORDER", "Add at least one product");
    if (doc.lines.some((l) => l.unresolved || !l.productId)) {
      throw new AppError("UNRESOLVED_ITEMS", "Resolve or remove unmatched products first");
    }
    const totals = new Map<string, number>();
    for (const l of doc.lines) totals.set(l.productId!, (totals.get(l.productId!) ?? 0) + l.quantityBaseUnits);
    const refs = [...totals.keys()].map((id) => col(ctx.storeId, "products").doc(id));
    const snaps = await Promise.all(refs.map((r) => tx.get(r)));
    const ts = Timestamp.now();
    snaps.forEach((s, i) => {
      if (!s.exists) throw notFound("Product");
      const p = productFromDoc(s.data()!);
      const delta = totals.get(p.productId)!;
      tx.update(refs[i], { availableStockBaseUnits: p.availableStockBaseUnits + delta, updatedAt: ts });
      const mid = `rcpt_${receiptId}_${p.productId}`;
      tx.set(
        col(ctx.storeId, "stockMovements").doc(mid),
        movementDoc(ctx.storeId, mid, p, "STOCK_RECEIVED", delta, p.availableStockBaseUnits, receiptId, "Stock received", { uid: ctx.uid, name: ctx.displayName }, ts),
      );
    });
    tx.update(ref, { status: "CONFIRMED", confirmedAt: ts, updatedAt: ts });
    audit(tx, ctx.storeId, {
      action: "STOCK_RECEIVED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "stockReceipt",
      targetId: receiptId,
      details: { products: totals.size },
    });
    return { replayed: false, receiptId, lines: doc.lines.length };
  });
  invalidateCatalog(ctx.storeId);
  return out;
}

function dedupe(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const a of list) {
    const k = a.trim().toLowerCase();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(a.trim());
    }
  }
  return out;
}
