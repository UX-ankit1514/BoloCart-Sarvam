// Order lifecycle services. All mutations are Firestore transactions with
// explicit authorization (Admin SDK bypasses rules) and idempotency keys.
import { Timestamp } from "firebase-admin/firestore";
import type { z } from "zod";
import type { OrderLine, Product } from "@/lib/domain/types";
import { applyOrderActions, OWNER_REVIEW_ACTIONS, type OrderAction } from "@/lib/domain/order-actions";
import { canCancel, canEditLines, canFinalize, canReturn, canReview, canSubmit, canView } from "@/lib/domain/order-state";
import { computeBill, effectiveLine } from "@/lib/domain/pricing";
import { formatQuantity } from "@/lib/domain/units";
import { adminDb } from "../firebase-admin";
import { AppError, forbidden, notFound } from "../errors";
import type { MemberContext } from "../auth";
import { audit, bumpUsage, col, invalidateCatalog, loadCatalog, orderSummaryFields, productFromDoc, storeRef, toCatalogProduct, type DraftBinding, type InvoiceDoc, type OrderDoc } from "./common";
import { movementDoc } from "./inventory";
import { istDate, receiptNumber } from "../util";
import type { finalizeSchema, voidSchema } from "@/lib/validation/schemas";

const orderRef = (storeId: string, orderId: string) => col(storeId, "orders").doc(orderId);

function assertVisible(order: OrderDoc | undefined, ctx: MemberContext): OrderDoc {
  // Unknown and out-of-scope orders look identical (no data leakage).
  if (!order || !canView(order, ctx.actor)) throw notFound("Order");
  return order;
}

export async function createDraft(ctx: MemberContext, orderId: string) {
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ref = orderRef(ctx.storeId, orderId);
    const [snap, store] = await Promise.all([tx.get(ref), tx.get(storeRef(ctx.storeId))]);
    if (snap.exists) {
      const existing = snap.data() as OrderDoc;
      if (existing.createdBy !== ctx.uid) throw notFound("Order");
      return { orderId, orderNumber: existing.orderNumber, revision: existing.revision, created: false };
    }
    const orderNumber = (store.get("nextOrderNumber") as number | undefined) ?? 1;
    const ts = Timestamp.now();
    const doc: OrderDoc = {
      orderId,
      storeId: ctx.storeId,
      orderNumber,
      createdBy: ctx.uid,
      createdByName: ctx.displayName,
      createdByRole: ctx.role,
      status: "DRAFT",
      revision: 1,
      items: [],
      history: [],
      appliedActionIds: [],
      submissionId: null,
      submittedAt: null,
      finalizedAt: null,
      cancelledAt: null,
      returnNote: null,
      cancelReason: null,
      invoiceId: null,
      estimatedTotalPaise: 0,
      itemCount: 0,
      warnings: { unresolved: 0, pendingOverrides: 0, unusual: 0 },
      lastHeard: null,
      createdAt: ts,
      updatedAt: ts,
    };
    tx.set(ref, doc);
    tx.update(storeRef(ctx.storeId), { nextOrderNumber: orderNumber + 1 });
    return { orderId, orderNumber, revision: 1, created: true };
  });
}

export async function applyActions(
  ctx: MemberContext,
  orderId: string,
  batch: { actionId: string; expectedRevision?: number; actions: OrderAction[] },
  heard?: { text: string; source: string },
  binding?: DraftBinding,
) {
  const catalog = (await loadCatalog(ctx.storeId)).map(toCatalogProduct);
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ref = orderRef(ctx.storeId, orderId);
    const snap = await tx.get(ref);
    const order = assertVisible(snap.data() as OrderDoc | undefined, ctx);
    if (order.appliedActionIds.includes(batch.actionId)) {
      return { order, result: null, replayed: true, revision: order.revision };
    }
    await binding?.check(tx);
    const readOnly = batch.actions.every((a) => a.type === "get_summary");
    if (!readOnly && !canEditLines(order, ctx.actor)) {
      throw new AppError("INVALID_STATE", order.status === "PENDING_REVIEW" ? "This order was sent to the owner and can no longer be edited" : "This order can no longer be edited");
    }
    if (batch.actions.some((a) => OWNER_REVIEW_ACTIONS.has(a.type)) && !canReview(order, ctx.actor)) {
      throw forbidden("Only the owner can approve prices during review");
    }
    if (batch.expectedRevision !== undefined && batch.expectedRevision !== order.revision) {
      throw new AppError("REVISION_CONFLICT", "This order changed. Review the latest version.", { revision: order.revision });
    }
    const outcome = applyOrderActions({ items: order.items, history: order.history }, batch.actions, {
      catalog,
      actor: ctx.actor,
      actionId: batch.actionId,
      reviewAllowed: canReview(order, ctx.actor),
      pricesNeedApproval: Boolean(binding),
    });
    const ts = Timestamp.now();
    const next: Partial<OrderDoc> = {
      items: outcome.state.items,
      history: outcome.state.history,
      appliedActionIds: [...order.appliedActionIds, batch.actionId].slice(-50),
      revision: outcome.changed ? order.revision + 1 : order.revision,
      updatedAt: ts,
      ...orderSummaryFields(outcome.state.items),
    };
    if (heard) next.lastHeard = { text: heard.text.slice(0, 300), source: heard.source, at: ts };
    tx.update(ref, next);
    const overrideDecisions = batch.actions.filter((a) => a.type === "approve_override" || a.type === "reject_override" || a.type === "set_rate");
    if (overrideDecisions.length) {
      audit(tx, ctx.storeId, {
        action: "PRICE_OVERRIDE",
        actorUid: ctx.uid,
        actorName: ctx.displayName,
        targetType: "order",
        targetId: orderId,
        details: { decisions: overrideDecisions.map((a) => a.type) },
      });
    }
    binding?.commit(tx, { result: outcome.result, items: outcome.state.items, revision: next.revision! });
    return { order: { ...order, ...next } as OrderDoc, result: outcome.result, replayed: false, revision: next.revision! };
  });
}

export async function submitOrder(ctx: MemberContext, orderId: string, submissionId: string, expectedRevision: number) {
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ref = orderRef(ctx.storeId, orderId);
    const idemRef = col(ctx.storeId, "idempotency").doc(`submit_${submissionId}`);
    const [snap, idem] = await Promise.all([tx.get(ref), tx.get(idemRef)]);
    const order = assertVisible(snap.data() as OrderDoc | undefined, ctx);
    if (idem.exists) {
      if (idem.get("orderId") !== orderId || idem.get("actorUid") !== ctx.uid) {
        throw new AppError("IDEMPOTENCY_MISMATCH", "This submission id was already used for a different order");
      }
      // Replay: return the original acknowledgement even if the owner has since changed the order.
      return { orderId, orderNumber: order.orderNumber, status: order.status, submittedAt: idem.get("submittedAt"), replayed: true };
    }
    if (!canSubmit(order, ctx.actor)) throw new AppError("INVALID_STATE", "This order cannot be sent right now");
    if (order.revision !== expectedRevision) {
      throw new AppError("REVISION_CONFLICT", "This order changed after you reviewed it. Check it and send again.", { revision: order.revision });
    }
    if (!order.items.length) throw new AppError("EMPTY_ORDER", "Add at least one item before sending");
    const ts = Timestamp.now();
    tx.update(ref, {
      status: "PENDING_REVIEW",
      submissionId,
      submittedAt: ts,
      revision: order.revision + 1,
      updatedAt: ts,
      returnNote: null,
    });
    tx.set(idemRef, { key: submissionId, operation: "submit", orderId, actorUid: ctx.uid, submittedAt: ts, createdAt: ts });
    audit(tx, ctx.storeId, {
      action: "ORDER_SUBMITTED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "order",
      targetId: orderId,
      details: { items: order.items.length, estimatedTotalPaise: order.estimatedTotalPaise },
    });
    return { orderId, orderNumber: order.orderNumber, status: "PENDING_REVIEW", submittedAt: ts, replayed: false };
  });
}

export async function returnOrder(ctx: MemberContext, orderId: string, expectedRevision: number, note: string) {
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ref = orderRef(ctx.storeId, orderId);
    const order = assertVisible((await tx.get(ref)).data() as OrderDoc | undefined, ctx);
    if (!canReturn(order, ctx.actor)) throw new AppError("INVALID_STATE", "This order cannot be returned");
    if (order.revision !== expectedRevision) throw new AppError("REVISION_CONFLICT", "This order changed. Review it again.", { revision: order.revision });
    const ts = Timestamp.now();
    tx.update(ref, { status: "RETURNED_FOR_CORRECTION", returnNote: note, revision: order.revision + 1, updatedAt: ts });
    audit(tx, ctx.storeId, { action: "ORDER_RETURNED", actorUid: ctx.uid, actorName: ctx.displayName, targetType: "order", targetId: orderId, details: { note } });
    return { orderId, status: "RETURNED_FOR_CORRECTION" };
  });
}

export async function cancelOrder(ctx: MemberContext, orderId: string, reason?: string) {
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ref = orderRef(ctx.storeId, orderId);
    const order = assertVisible((await tx.get(ref)).data() as OrderDoc | undefined, ctx);
    if (order.status === "CANCELLED") return { orderId, status: "CANCELLED", replayed: true };
    if (!canCancel(order, ctx.actor)) {
      throw new AppError("INVALID_STATE", order.status === "FINALIZED" ? "Finalized bills must be voided, not cancelled" : "You cannot cancel this order");
    }
    const ts = Timestamp.now();
    // Cancellation never touches inventory: no bill, no stock movement.
    tx.update(ref, { status: "CANCELLED", cancelledAt: ts, cancelReason: reason ?? null, revision: order.revision + 1, updatedAt: ts });
    audit(tx, ctx.storeId, { action: "ORDER_CANCELLED", actorUid: ctx.uid, actorName: ctx.displayName, targetType: "order", targetId: orderId, details: { reason: reason ?? null } });
    return { orderId, status: "CANCELLED", replayed: false };
  });
}

// ── Review quote & finalization ─────────────────────────────────────────────

export interface QuoteLine {
  lineId: string;
  productId: string | null;
  name: string;
  variant: string | null;
  query: string;
  quantityBaseUnits: number;
  quantityLabel: string;
  baseUnit: string | null;
  sellUnit: string | null;
  unitsPerSellUnit: number | null;
  catalogRatePaise: number | null;
  priceVersion: number | null;
  stalePrice: { fromPaise: number; toPaise: number } | null;
  ratePaise: number | null;
  amountPaise: number | null;
  taxPaise: number;
  usesOverride: boolean;
  override: OrderLine["override"];
  unresolved: OrderLine["unresolved"];
  unusualQuantity: OrderLine["unusualQuantity"];
  inactive: boolean;
  stock: { available: number; requested: number; shortage: boolean; low: boolean } | null;
}

export interface Quote {
  orderId: string;
  orderNumber: number;
  status: string;
  revision: number;
  createdBy: string;
  createdByName: string;
  taxEnabled: boolean;
  lines: QuoteLine[];
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
  priceVersions: Record<string, number>;
  blocking: { code: string; message: string; lineId?: string }[];
}

export function buildQuote(order: OrderDoc, products: Map<string, Product>, taxEnabled: boolean): Quote {
  const requested = new Map<string, number>();
  for (const l of order.items) if (l.productId && !l.unresolved) requested.set(l.productId, (requested.get(l.productId) ?? 0) + l.quantityBaseUnits);
  const blocking: Quote["blocking"] = [];
  const priceVersions: Record<string, number> = {};
  const billInputs: Parameters<typeof computeBill>[0] = [];
  const lines: QuoteLine[] = order.items.map((l) => {
    const p = l.productId ? products.get(l.productId) : undefined;
    if (p) priceVersions[p.productId] = p.priceVersion;
    const name = l.productName ?? l.query;
    const base: QuoteLine = {
      lineId: l.lineId,
      productId: l.productId,
      name,
      variant: l.variant,
      query: l.query,
      quantityBaseUnits: l.quantityBaseUnits,
      quantityLabel: l.productId && l.quantityBaseUnits > 0 ? formatQuantity(l.quantityBaseUnits, l.baseUnit, l.sellUnit) : l.spokenQuantity ? `${l.spokenQuantity} ${l.spokenUnit ?? ""}`.trim() : "—",
      baseUnit: l.baseUnit,
      sellUnit: l.sellUnit,
      unitsPerSellUnit: l.unitsPerSellUnit,
      catalogRatePaise: p?.sellingPricePaise ?? null,
      priceVersion: p?.priceVersion ?? null,
      stalePrice: p && l.catalogRatePaise !== null && l.catalogRatePaise !== p.sellingPricePaise ? { fromPaise: l.catalogRatePaise, toPaise: p.sellingPricePaise } : null,
      ratePaise: null,
      amountPaise: null,
      taxPaise: 0,
      usesOverride: false,
      override: l.override,
      unresolved: l.unresolved,
      unusualQuantity: l.unusualQuantity,
      inactive: Boolean(p && !p.isActive),
      stock: null,
    };
    if (l.unresolved || !l.productId) {
      blocking.push({ code: "UNRESOLVED_ITEMS", message: `Resolve "${l.query}"`, lineId: l.lineId });
      return base;
    }
    if (!p) {
      blocking.push({ code: "UNRESOLVED_ITEMS", message: `${name} is no longer in the catalog`, lineId: l.lineId });
      return base;
    }
    if (!p.isActive) blocking.push({ code: "UNRESOLVED_ITEMS", message: `${name} is marked inactive`, lineId: l.lineId });
    const ov = l.override;
    if (ov && (ov.status === "PENDING" || (ov.status === "APPROVED" && ov.lineRev !== l.lineRev))) {
      blocking.push({ code: "OVERRIDE_PENDING", message: `Approve or reject the proposed price for ${name}`, lineId: l.lineId });
    }
    if (l.unusualQuantity && !l.unusualQuantity.acknowledged) {
      blocking.push({ code: "UNUSUAL_QUANTITY", message: `Confirm the unusual quantity for ${name}`, lineId: l.lineId });
    }
    const req = requested.get(p.productId) ?? 0;
    const shortage = req > p.availableStockBaseUnits;
    if (shortage && !blocking.some((b) => b.code === "INSUFFICIENT_STOCK" && b.message.includes(name))) {
      blocking.push({
        code: "INSUFFICIENT_STOCK",
        message: `Only ${formatQuantity(p.availableStockBaseUnits, p.baseUnit, p.sellUnit)} of ${name} in stock`,
        lineId: l.lineId,
      });
    }
    base.stock = {
      available: p.availableStockBaseUnits,
      requested: req,
      shortage,
      low: p.availableStockBaseUnits - req <= p.lowStockThresholdBaseUnits,
    };
    const input = { line: l, catalogRatePaise: p.sellingPricePaise, unitsPerSellUnit: p.unitsPerSellUnit, tax: p.taxConfiguration };
    const eff = effectiveLine(input);
    base.ratePaise = eff.ratePaise;
    base.amountPaise = eff.amountPaise;
    base.usesOverride = eff.usesOverride;
    billInputs.push(input);
    return base;
  });
  if (!order.items.length) blocking.push({ code: "EMPTY_ORDER", message: "The order has no items" });
  const bill = computeBill(billInputs, { taxEnabled, discountPaise: 0 });
  for (const pl of bill.lines) {
    const ql = lines.find((x) => x.lineId === pl.lineId);
    if (ql) ql.taxPaise = pl.taxPaise;
  }
  return {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    status: order.status,
    revision: order.revision,
    createdBy: order.createdBy,
    createdByName: order.createdByName,
    taxEnabled,
    lines,
    subtotalPaise: bill.subtotalPaise,
    taxPaise: bill.taxPaise,
    totalPaise: bill.totalPaise,
    priceVersions,
    blocking,
  };
}

export async function getReview(ctx: MemberContext, orderId: string): Promise<Quote> {
  const db = adminDb();
  const [orderSnap, storeSnap, productsSnap] = await Promise.all([
    orderRef(ctx.storeId, orderId).get(),
    storeRef(ctx.storeId).get(),
    col(ctx.storeId, "products").get(),
  ]);
  void db;
  const order = assertVisible(orderSnap.data() as OrderDoc | undefined, ctx);
  if (ctx.role !== "OWNER") throw forbidden("Only the owner can review bills");
  const products = new Map(productsSnap.docs.map((d) => [d.id, productFromDoc(d.data())]));
  return buildQuote(order, products, Boolean(storeSnap.get("taxEnabled")));
}

export async function finalizeOrder(ctx: MemberContext, orderId: string, input: z.infer<typeof finalizeSchema>) {
  const db = adminDb();
  const result = await db.runTransaction(async (tx) => {
    // ── reads (all before any write) ──
    const ref = orderRef(ctx.storeId, orderId);
    const invoiceRef = col(ctx.storeId, "invoices").doc(orderId);
    const idemRef = col(ctx.storeId, "idempotency").doc(`finalize_${input.idempotencyKey}`);
    const memberRef = db.doc(`stores/${ctx.storeId}/members/${ctx.uid}`);
    const [orderSnap, invoiceSnap, idemSnap, storeSnap, memberSnap] = await Promise.all([
      tx.get(ref),
      tx.get(invoiceRef),
      tx.get(idemRef),
      tx.get(storeRef(ctx.storeId)),
      tx.get(memberRef),
    ]);
    // 1. authenticated owner with active membership (re-checked inside the transaction)
    if (memberSnap.get("status") !== "ACTIVE" || memberSnap.get("role") !== "OWNER") throw forbidden("Only an active owner can finalize bills");
    const order = assertVisible(orderSnap.data() as OrderDoc | undefined, ctx);
    // 8. idempotency: a replay returns the original bill and never deducts twice
    if (idemSnap.exists && idemSnap.get("orderId") !== orderId) {
      throw new AppError("IDEMPOTENCY_MISMATCH", "This finalization key was used for a different order");
    }
    if (order.status === "FINALIZED" || order.status === "VOIDED") {
      if (!invoiceSnap.exists) throw new AppError("INVALID_STATE", "Order already finalized");
      return { invoice: invoiceSnap.data() as InvoiceDoc, replayed: true };
    }
    // 2. state & revision
    if (!canFinalize(order, ctx.actor)) throw new AppError("INVALID_STATE", "Only orders pending review can be finalized");
    if (order.revision !== input.expectedRevision) {
      throw new AppError("REVISION_CONFLICT", "This order changed while you were reviewing it. Review the latest version.", { revision: order.revision });
    }
    const productIds = [...new Set(order.items.map((l) => l.productId).filter((id): id is string => Boolean(id)))];
    const productRefs = productIds.map((id) => col(ctx.storeId, "products").doc(id));
    const productSnaps = await Promise.all(productRefs.map((r) => tx.get(r)));
    const products = new Map<string, Product>();
    productSnaps.forEach((s) => s.exists && products.set(s.id, productFromDoc(s.data()!)));

    // 3–7. resolved, approved, valid quantities, server-side totals, stock
    const quote = buildQuote(order, products, Boolean(storeSnap.get("taxEnabled")));
    for (const [pid, version] of Object.entries(quote.priceVersions)) {
      if (input.priceVersions[pid] !== version) {
        throw new AppError("STALE_PRICE", "Prices changed since you opened this bill. Review the updated prices.", { quote });
      }
    }
    if (quote.blocking.length) {
      const first = quote.blocking[0];
      const code = (["UNRESOLVED_ITEMS", "OVERRIDE_PENDING", "UNUSUAL_QUANTITY", "INSUFFICIENT_STOCK", "EMPTY_ORDER"].includes(first.code) ? first.code : "INVALID_STATE") as
        | "UNRESOLVED_ITEMS"
        | "OVERRIDE_PENDING"
        | "UNUSUAL_QUANTITY"
        | "INSUFFICIENT_STOCK"
        | "EMPTY_ORDER";
      throw new AppError(code, first.message, { blocking: quote.blocking, quote });
    }
    const billInputs = order.items.map((l) => {
      const p = products.get(l.productId!)!;
      return { line: l, catalogRatePaise: p.sellingPricePaise, unitsPerSellUnit: p.unitsPerSellUnit, tax: p.taxConfiguration };
    });
    const bill = computeBill(billInputs, { taxEnabled: quote.taxEnabled, discountPaise: input.discountPaise });

    // ── writes ──
    const ts = Timestamp.now();
    const seq = (storeSnap.get("nextReceiptNumber") as number | undefined) ?? 1;
    const invoice: InvoiceDoc = {
      invoiceId: orderId,
      orderId,
      storeId: ctx.storeId,
      receiptNumber: receiptNumber(seq),
      receiptSeq: seq,
      orderNumber: order.orderNumber,
      storeSnapshot: {
        name: storeSnap.get("name"),
        address: storeSnap.get("address") ?? null,
        contactNumber: storeSnap.get("contactNumber") ?? null,
        gstin: storeSnap.get("gstin") ?? null,
      },
      itemSnapshots: order.items.map((l, i) => {
        const p = products.get(l.productId!)!;
        const priced = bill.lines[i];
        return {
          lineId: l.lineId,
          productId: p.productId,
          name: p.name,
          variant: p.variant,
          quantityBaseUnits: l.quantityBaseUnits,
          baseUnit: p.baseUnit,
          sellUnit: p.sellUnit,
          unitsPerSellUnit: p.unitsPerSellUnit,
          ratePaise: priced.ratePaise,
          catalogRatePaise: p.sellingPricePaise,
          amountPaise: priced.amountPaise,
          taxPaise: priced.taxPaise,
          taxMode: quote.taxEnabled ? p.taxConfiguration.mode : "NONE",
          taxRateBasisPoints: quote.taxEnabled ? p.taxConfiguration.rateBasisPoints : 0,
          priceSource: priced.usesOverride ? "OVERRIDE" : "CATALOG",
        };
      }),
      subtotalPaise: bill.subtotalPaise,
      discountPaise: bill.discountPaise,
      taxPaise: bill.taxPaise,
      totalPaise: bill.totalPaise,
      taxEnabled: quote.taxEnabled,
      paymentMethod: input.paymentMethod,
      paymentStatus: input.paymentStatus,
      finalizedBy: ctx.uid,
      finalizedByName: ctx.displayName,
      orderCreatedBy: order.createdBy,
      orderCreatedByName: order.createdByName,
      businessDate: istDate(ts.toDate()),
      status: "ACTIVE",
      void: null,
      createdAt: ts,
    };
    tx.set(invoiceRef, invoice);

    const perProduct = new Map<string, number>();
    for (const l of order.items) perProduct.set(l.productId!, (perProduct.get(l.productId!) ?? 0) + l.quantityBaseUnits);
    for (const [pid, qty] of perProduct) {
      const p = products.get(pid)!;
      const remaining = p.availableStockBaseUnits - qty;
      if (remaining < 0) throw new AppError("INSUFFICIENT_STOCK", `Not enough ${p.name} in stock`);
      tx.update(col(ctx.storeId, "products").doc(pid), { availableStockBaseUnits: remaining, updatedAt: ts });
      const mid = `sale_${orderId}_${pid}`;
      tx.set(
        col(ctx.storeId, "stockMovements").doc(mid),
        movementDoc(ctx.storeId, mid, p, "SALE", -qty, p.availableStockBaseUnits, orderId, `Sale ${invoice.receiptNumber}`, { uid: ctx.uid, name: ctx.displayName }, ts),
      );
    }
    tx.update(ref, {
      status: "FINALIZED",
      finalizedAt: ts,
      invoiceId: orderId,
      revision: order.revision + 1,
      updatedAt: ts,
      subtotalPaise: bill.subtotalPaise,
      discountPaise: bill.discountPaise,
      taxPaise: bill.taxPaise,
      totalPaise: bill.totalPaise,
    });
    tx.update(storeRef(ctx.storeId), { nextReceiptNumber: seq + 1 });
    tx.set(idemRef, { key: input.idempotencyKey, operation: "finalize", orderId, actorUid: ctx.uid, createdAt: ts });
    audit(tx, ctx.storeId, {
      action: "BILL_FINALIZED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "invoice",
      targetId: orderId,
      details: { receiptNumber: invoice.receiptNumber, totalPaise: invoice.totalPaise, overrides: invoice.itemSnapshots.filter((s) => s.priceSource === "OVERRIDE").length },
    });
    bumpUsage(tx, ctx.storeId, { billsFinalized: 1, salesPaise: invoice.totalPaise });
    return { invoice, replayed: false };
  });
  invalidateCatalog(ctx.storeId);
  return result;
}

export async function voidInvoice(ctx: MemberContext, invoiceId: string, input: z.infer<typeof voidSchema>) {
  const db = adminDb();
  const result = await db.runTransaction(async (tx) => {
    const invoiceRef = col(ctx.storeId, "invoices").doc(invoiceId);
    const invoiceSnap = await tx.get(invoiceRef);
    if (!invoiceSnap.exists) throw notFound("Bill");
    const invoice = invoiceSnap.data() as InvoiceDoc;
    if (invoice.status === "VOIDED") return { invoiceId, status: "VOIDED", replayed: true };
    const sold = new Map<string, number>();
    for (const s of invoice.itemSnapshots) sold.set(s.productId, (sold.get(s.productId) ?? 0) + s.quantityBaseUnits);
    const returned = input.returnedItems.filter((r) => r.quantityBaseUnits > 0);
    for (const r of returned) {
      const max = sold.get(r.productId);
      if (max === undefined) throw new AppError("VALIDATION_FAILED", "Returned product is not on this bill");
      if (r.quantityBaseUnits > max) throw new AppError("VALIDATION_FAILED", "Cannot return more than was sold");
    }
    const productRefs = returned.map((r) => col(ctx.storeId, "products").doc(r.productId));
    const productSnaps = await Promise.all(productRefs.map((r) => tx.get(r)));
    const orderRefDoc = orderRef(ctx.storeId, invoice.orderId);
    const orderSnap = await tx.get(orderRefDoc);
    const ts = Timestamp.now();
    // A financial reversal never implies goods came back: only restock what was returned.
    productSnaps.forEach((s, i) => {
      if (!s.exists) return;
      const p = productFromDoc(s.data()!);
      const qty = returned[i].quantityBaseUnits;
      tx.update(productRefs[i], { availableStockBaseUnits: p.availableStockBaseUnits + qty, updatedAt: ts });
      const mid = `return_${invoiceId}_${p.productId}`;
      tx.set(
        col(ctx.storeId, "stockMovements").doc(mid),
        movementDoc(ctx.storeId, mid, p, "SALE_RETURN", qty, p.availableStockBaseUnits, invoiceId, `Returned from ${invoice.receiptNumber}`, { uid: ctx.uid, name: ctx.displayName }, ts),
      );
    });
    tx.update(invoiceRef, {
      status: "VOIDED",
      void: { reason: input.reason, voidedBy: ctx.uid, voidedByName: ctx.displayName, voidedAt: ts, returnedItems: returned },
    });
    if (orderSnap.exists) tx.update(orderRefDoc, { status: "VOIDED", updatedAt: ts, revision: (orderSnap.get("revision") as number) + 1 });
    audit(tx, ctx.storeId, {
      action: "BILL_VOIDED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "invoice",
      targetId: invoiceId,
      details: { reason: input.reason, returned: returned.length, totalPaise: invoice.totalPaise },
    });
    bumpUsage(tx, ctx.storeId, { billsVoided: 1 });
    return { invoiceId, status: "VOIDED", replayed: false };
  });
  invalidateCatalog(ctx.storeId);
  return result;
}

export async function getInvoice(ctx: MemberContext, invoiceId: string) {
  if (ctx.role !== "OWNER") throw forbidden();
  const snap = await col(ctx.storeId, "invoices").doc(invoiceId).get();
  if (!snap.exists) throw notFound("Bill");
  return snap.data() as InvoiceDoc;
}
