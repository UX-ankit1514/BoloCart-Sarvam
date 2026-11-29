// Builds an isolated store (owner + helper + sample catalog) through the real API handlers.
import { call, newId, signUp, type TestUser } from "../helpers";
import { POST as createStore } from "@/app/api/stores/route";
import { POST as invite } from "@/app/api/team/invite/route";
import { POST as join } from "@/app/api/team/join/route";
import { POST as createOrder } from "@/app/api/orders/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as submit } from "@/app/api/orders/[id]/submit/route";
import { GET as review } from "@/app/api/orders/[id]/review/route";
import { POST as finalize } from "@/app/api/orders/[id]/finalize/route";
import { adminDb } from "@/lib/server/firebase-admin";
import type { OrderAction } from "@/lib/domain/order-actions";

export interface StoreFixture {
  storeId: string;
  owner: TestUser;
  helper: TestUser;
}

export async function makeStore(label = "store"): Promise<StoreFixture> {
  const owner = await signUp(`${label}-owner`);
  const created = await call<{ storeId: string }>(createStore, {
    token: owner.token,
    body: { storeName: `Test ${label}`, ownerName: "Owner", preferredLanguage: "hinglish", sampleCatalog: true },
  });
  if (created.status !== 200) throw new Error(`createStore ${created.status} ${JSON.stringify(created.body)}`);
  const helper = await signUp(`${label}-helper`);
  const inv = await call<{ code: string }>(invite, { token: owner.token, body: { expiresInHours: 24 } });
  const joined = await call(join, { token: helper.token, body: { code: inv.body.code, displayName: "Helper" } });
  if (joined.status !== 200) throw new Error(`join ${joined.status} ${JSON.stringify(joined.body)}`);
  return { storeId: created.body.storeId, owner, helper };
}

export async function draftWith(user: TestUser, actions: OrderAction[]): Promise<{ orderId: string; revision: number }> {
  const orderId = newId();
  const c = await call(createOrder, { token: user.token, body: { orderId } });
  if (c.status !== 200) throw new Error(`create ${c.status} ${JSON.stringify(c.body)}`);
  const p = await call<{ revision: number }>(patchOrder, { token: user.token, params: { id: orderId }, method: "PATCH", body: { actionId: newId(), actions } });
  if (p.status !== 200) throw new Error(`patch ${p.status} ${JSON.stringify(p.body)}`);
  return { orderId, revision: p.body.revision };
}

export async function submitted(user: TestUser, actions: OrderAction[]): Promise<string> {
  const { orderId, revision } = await draftWith(user, actions);
  const s = await call(submit, { token: user.token, params: { id: orderId }, body: { submissionId: newId(), expectedRevision: revision } });
  if (s.status !== 200) throw new Error(`submit ${s.status} ${JSON.stringify(s.body)}`);
  return orderId;
}

export interface QuoteBody {
  revision: number;
  priceVersions: Record<string, number>;
  totalPaise: number;
  blocking: { code: string }[];
}

export async function getQuote(owner: TestUser, orderId: string) {
  return call<QuoteBody>(review, { token: owner.token, params: { id: orderId } });
}

export async function finalizeWith(owner: TestUser, orderId: string, quote: QuoteBody, key = newId(), extra: Record<string, unknown> = {}) {
  return call<{ invoice: { receiptNumber: string; totalPaise: number }; replayed: boolean; code?: string }>(finalize, {
    token: owner.token,
    params: { id: orderId },
    body: { idempotencyKey: key, expectedRevision: quote.revision, priceVersions: quote.priceVersions, discountPaise: 0, paymentMethod: "CASH", paymentStatus: "RECEIVED", ...extra },
  });
}

export async function stock(storeId: string, productId: string): Promise<number> {
  const snap = await adminDb().doc(`stores/${storeId}/products/${productId}`).get();
  return snap.get("availableStockBaseUnits") as number;
}

export async function movementCount(storeId: string, productId: string, type: string): Promise<number> {
  const snap = await adminDb().collection(`stores/${storeId}/stockMovements`).where("productId", "==", productId).where("movementType", "==", type).get();
  return snap.size;
}
