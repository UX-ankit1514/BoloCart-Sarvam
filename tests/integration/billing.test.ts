// Billing, finalization and inventory against the real Firestore + Auth emulators.
import { beforeAll, describe, expect, it } from "vitest";
import "../helpers";
import { call, newId } from "../helpers";
import { draftWith, finalizeWith, getQuote, makeStore, movementCount, stock, submitted, type StoreFixture } from "./fixture";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as cancel } from "@/app/api/orders/[id]/cancel/route";
import { PATCH as patchProduct } from "@/app/api/products/[id]/route";
import { POST as voidBill } from "@/app/api/bills/[id]/void/route";
import { POST as createReceipt } from "@/app/api/inventory/receipts/route";
import { PATCH as patchReceipt } from "@/app/api/inventory/receipts/[id]/route";
import { POST as receive } from "@/app/api/inventory/receive/route";
import { POST as adjust } from "@/app/api/inventory/adjust/route";
import { adminDb } from "@/lib/server/firebase-admin";

let s: StoreFixture;
beforeAll(async () => {
  s = await makeStore("billing");
});

describe("finalization", () => {
  it("draft and submitted orders do not deduct stock; finalizing deducts exactly", async () => {
    const before = await stock(s.storeId, "rice-loose");
    const orderId = await submitted(s.helper, [{ type: "add_product", productId: "rice-loose", quantity: 0.5, unit: "kg" }]);
    expect(await stock(s.storeId, "rice-loose")).toBe(before);
    const q = await getQuote(s.owner, orderId);
    expect(q.body.totalPaise).toBe(10_000);
    const f = await finalizeWith(s.owner, orderId, q.body);
    expect(f.status).toBe(200);
    expect(f.body.invoice.totalPaise).toBe(10_000);
    expect(await stock(s.storeId, "rice-loose")).toBe(before - 500);
  });

  it("duplicate finalization returns the same invoice with no extra deduction", async () => {
    const before = await stock(s.storeId, "pepsi-500ml");
    const orderId = await submitted(s.helper, [{ type: "add_product", productId: "pepsi-500ml", quantity: 2, unit: null }]);
    const q = await getQuote(s.owner, orderId);
    const key = newId();
    const [a, b, c] = await Promise.all([finalizeWith(s.owner, orderId, q.body, key), finalizeWith(s.owner, orderId, q.body, key), finalizeWith(s.owner, orderId, q.body, newId())]);
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(new Set([a.body.invoice.receiptNumber, b.body.invoice.receiptNumber, c.body.invoice.receiptNumber]).size).toBe(1);
    expect(await stock(s.storeId, "pepsi-500ml")).toBe(before - 2);
    const invoices = await adminDb().collection(`stores/${s.storeId}/invoices`).where("orderId", "==", orderId).get();
    expect(invoices.size).toBe(1);
  });

  it("two sales competing for the last stock never go negative", async () => {
    // Good Day starts at 3 in the sample catalog.
    const start = await stock(s.storeId, "good-day-100g");
    const a = await submitted(s.helper, [{ type: "add_product", productId: "good-day-100g", quantity: 2, unit: null }]);
    const b = await submitted(s.helper, [{ type: "add_product", productId: "good-day-100g", quantity: 2, unit: null }]);
    const [qa, qb] = await Promise.all([getQuote(s.owner, a), getQuote(s.owner, b)]);
    const results = await Promise.all([finalizeWith(s.owner, a, qa.body), finalizeWith(s.owner, b, qb.body)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe("INSUFFICIENT_STOCK");
    expect(await stock(s.storeId, "good-day-100g")).toBe(start - 2);
  });

  it("a stale revision is rejected with a conflict", async () => {
    const orderId = await submitted(s.helper, [{ type: "add_product", productId: "maggi-35g", quantity: 1, unit: null }]);
    const q = await getQuote(s.owner, orderId);
    await call(patchOrder, { token: s.owner.token, params: { id: orderId }, method: "PATCH", body: { actionId: newId(), actions: [{ type: "add_product", productId: "maggi-35g", quantity: 1, unit: null }] } });
    const f = await finalizeWith(s.owner, orderId, q.body);
    expect(f.status).toBe(409);
    expect(f.body.code).toBe("REVISION_CONFLICT");
  });

  it("a catalog price change after review requires a fresh review", async () => {
    const orderId = await submitted(s.helper, [{ type: "add_product", productId: "tata-salt-1kg", quantity: 1, unit: null }]);
    const q = await getQuote(s.owner, orderId);
    const changed = await call(patchProduct, { token: s.owner.token, params: { id: "tata-salt-1kg" }, method: "PATCH", body: { sellingPricePaise: 3000 } });
    expect(changed.status).toBe(200);
    const f = await finalizeWith(s.owner, orderId, q.body);
    expect(f.status).toBe(409);
    expect(f.body.code).toBe("STALE_PRICE");
    const fresh = await getQuote(s.owner, orderId);
    const ok = await finalizeWith(s.owner, orderId, fresh.body);
    expect(ok.status).toBe(200);
    expect(ok.body.invoice.totalPaise).toBe(3000);
  });

  it("helper price proposals block finalization until the owner approves", async () => {
    const { orderId, revision } = await draftWith(s.helper, [
      { type: "add_items", items: [{ product_query: "chawal", quantity: 0.5, unit: "kg", spoken_rate_paise: 22_000, spoken_price_kind: "UNIT_RATE", rate_unit: "kg" }] },
    ]);
    const { POST: submit } = await import("@/app/api/orders/[id]/submit/route");
    await call(submit, { token: s.helper.token, params: { id: orderId }, body: { submissionId: newId(), expectedRevision: revision } });
    let q = await getQuote(s.owner, orderId);
    expect(q.body.blocking.map((b) => b.code)).toContain("OVERRIDE_PENDING");
    const blocked = await finalizeWith(s.owner, orderId, q.body);
    expect(blocked.body.code).toBe("OVERRIDE_PENDING");
    const order = await adminDb().doc(`stores/${s.storeId}/orders/${orderId}`).get();
    const lineId = (order.get("items") as { lineId: string }[])[0].lineId;
    // Helpers can never approve their own proposal.
    const helperApprove = await call(patchOrder, { token: s.helper.token, params: { id: orderId }, method: "PATCH", body: { actionId: newId(), actions: [{ type: "approve_override", lineId }] } });
    expect(helperApprove.status).toBe(409);
    const approved = await call(patchOrder, { token: s.owner.token, params: { id: orderId }, method: "PATCH", body: { actionId: newId(), actions: [{ type: "approve_override", lineId }] } });
    expect(approved.status).toBe(200);
    q = await getQuote(s.owner, orderId);
    const f = await finalizeWith(s.owner, orderId, q.body);
    expect(f.status).toBe(200);
    expect(f.body.invoice.totalPaise).toBe(11_000); // 500 g × ₹220/kg
  });

  it("unresolved items and unusual quantities block finalization", async () => {
    const orderId = await submitted(s.helper, [{ type: "add_items", items: [{ product_query: "Maggi", quantity: 2, unit: "packet" }] }]);
    const q = await getQuote(s.owner, orderId);
    expect((await finalizeWith(s.owner, orderId, q.body)).body.code).toBe("UNRESOLVED_ITEMS");
    const big = await submitted(s.helper, [{ type: "add_items", items: [{ product_query: "dal", quantity: 30, unit: "kg" }] }]);
    const qb = await getQuote(s.owner, big);
    expect((await finalizeWith(s.owner, big, qb.body)).body.code).toBe("UNUSUAL_QUANTITY");
  });

  it("cancelling creates no bill and leaves stock unchanged", async () => {
    const before = await stock(s.storeId, "atta-loose");
    const orderId = await submitted(s.helper, [{ type: "add_product", productId: "atta-loose", quantity: 1, unit: "kg" }]);
    const c = await call(cancel, { token: s.owner.token, params: { id: orderId }, body: { reason: "Customer cancelled" } });
    expect(c.status).toBe(200);
    expect(await stock(s.storeId, "atta-loose")).toBe(before);
    expect((await adminDb().doc(`stores/${s.storeId}/invoices/${orderId}`).get()).exists).toBe(false);
  });

  it("voiding restores only the quantities actually returned", async () => {
    const orderId = await submitted(s.helper, [{ type: "add_product", productId: "eggs", quantity: 6, unit: null }]);
    const q = await getQuote(s.owner, orderId);
    await finalizeWith(s.owner, orderId, q.body);
    const afterSale = await stock(s.storeId, "eggs");
    const v = await call(voidBill, { token: s.owner.token, params: { id: orderId }, body: { reason: "Two eggs broken, returned four", idempotencyKey: newId(), returnedItems: [{ productId: "eggs", quantityBaseUnits: 4 }] } });
    expect(v.status).toBe(200);
    expect(await stock(s.storeId, "eggs")).toBe(afterSale + 4);
    const inv = await adminDb().doc(`stores/${s.storeId}/invoices/${orderId}`).get();
    expect(inv.get("status")).toBe("VOIDED");
    expect(inv.get("totalPaise")).toBe(4200); // original invoice preserved
  });
});

describe("inventory", () => {
  it("stock receipts add stock once, even if confirmed twice", async () => {
    const before = await stock(s.storeId, "sugar-loose");
    const receiptId = newId();
    await call(createReceipt, { token: s.owner.token, body: { receiptId } });
    const p = await call<{ revision: number }>(patchReceipt, {
      token: s.owner.token,
      params: { id: receiptId },
      method: "PATCH",
      body: { actionId: newId(), actions: [{ type: "add_items", items: [{ product_query: "cheeni", quantity: 50, unit: "kg" }] }] },
    });
    const body = { receiptId, expectedRevision: p.body.revision };
    const [a, b] = await Promise.all([call(receive, { token: s.owner.token, body }), call(receive, { token: s.owner.token, body })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await stock(s.storeId, "sugar-loose")).toBe(before + 50_000);
    expect(await movementCount(s.storeId, "sugar-loose", "STOCK_RECEIVED")).toBe(1);
  });

  it("adjustments are ledgered and can never make stock negative", async () => {
    const before = await stock(s.storeId, "lays-magic-masala-52g");
    const key = newId();
    const ok = await call(adjust, { token: s.owner.token, body: { productId: "lays-magic-masala-52g", reason: "DAMAGED", deltaBaseUnits: 1, idempotencyKey: key } });
    const replay = await call(adjust, { token: s.owner.token, body: { productId: "lays-magic-masala-52g", reason: "DAMAGED", deltaBaseUnits: 1, idempotencyKey: key } });
    expect([ok.status, replay.status]).toEqual([200, 200]);
    expect(await stock(s.storeId, "lays-magic-masala-52g")).toBe(before - 1);
    const neg = await call<{ code: string }>(adjust, { token: s.owner.token, body: { productId: "lays-magic-masala-52g", reason: "MISSING", deltaBaseUnits: 999, idempotencyKey: newId() } });
    expect(neg.status).toBe(409);
    expect(neg.body.code).toBe("INSUFFICIENT_STOCK");
  });
});
