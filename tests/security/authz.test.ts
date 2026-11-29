// Server-side authorization (PRD §32.1, §32.6) through the real route handlers.
import { beforeAll, describe, expect, it } from "vitest";
import "../helpers";
import { call, newId, signUp } from "../helpers";
import { finalizeWith, getQuote, makeStore, submitted, type StoreFixture } from "../integration/fixture";
import { POST as finalize } from "@/app/api/orders/[id]/finalize/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as createOrder } from "@/app/api/orders/route";
import { POST as createProduct } from "@/app/api/products/route";
import { POST as invite } from "@/app/api/team/invite/route";
import { POST as join } from "@/app/api/team/join/route";
import { POST as revoke } from "@/app/api/team/revoke/route";
import { GET as review } from "@/app/api/orders/[id]/review/route";
import { GET as catalog } from "@/app/api/catalog/route";
import { adminDb } from "@/lib/server/firebase-admin";
import { Timestamp } from "firebase-admin/firestore";
import { sha256 } from "@/lib/server/util";

let a: StoreFixture;
let b: StoreFixture;
beforeAll(async () => {
  [a, b] = await Promise.all([makeStore("authz-a"), makeStore("authz-b")]);
});

describe("authentication", () => {
  it("rejects missing and invalid tokens", async () => {
    expect((await call(catalog, {})).status).toBe(401);
    expect((await call(catalog, { token: "not-a-real-token" })).status).toBe(401);
  });
  it("a signed-in user without a store cannot reach store data", async () => {
    const stranger = await signUp("stranger");
    const res = await call<{ code: string }>(catalog, { token: stranger.token });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("NO_STORE");
  });
});

describe("role permissions", () => {
  it("helpers cannot finalize, review, change the catalog or invite", async () => {
    const orderId = await submitted(a.helper, [{ type: "add_product", productId: "maggi-35g", quantity: 1, unit: null }]);
    const fin = await call(finalize, {
      token: a.helper.token,
      params: { id: orderId },
      body: { idempotencyKey: newId(), expectedRevision: 3, priceVersions: {}, discountPaise: 0, paymentMethod: "CASH", paymentStatus: "RECEIVED" },
    });
    expect(fin.status).toBe(403);
    expect((await call(review, { token: a.helper.token, params: { id: orderId } })).status).toBe(403);
    expect(
      (await call(createProduct, { token: a.helper.token, body: { name: "X", category: "Other", baseUnit: "unit", sellUnit: "packet", sellingPricePaise: 100 } })).status,
    ).toBe(403);
    expect((await call(invite, { token: a.helper.token, body: {} })).status).toBe(403);
  });

  it("helpers cannot read or edit another member's order", async () => {
    const { orderId } = { orderId: newId() };
    await call(createOrder, { token: a.owner.token, body: { orderId } });
    const res = await call(patchOrder, { token: a.helper.token, params: { id: orderId }, method: "PATCH", body: { actionId: newId(), actions: [{ type: "undo" }] } });
    expect(res.status).toBe(404);
  });
});

describe("store isolation", () => {
  it("an owner of store B cannot review or finalize store A's order (looks not found)", async () => {
    const orderId = await submitted(a.helper, [{ type: "add_product", productId: "maggi-35g", quantity: 1, unit: null }]);
    const qa = await getQuote(a.owner, orderId);
    expect((await call(review, { token: b.owner.token, params: { id: orderId } })).status).toBe(404);
    const cross = await finalizeWith(b.owner, orderId, qa.body);
    expect(cross.status).toBe(404);
  });
  it("guessing a random order id reveals nothing", async () => {
    const res = await call<{ code: string; message: string }>(review, { token: a.owner.token, params: { id: newId() } });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe("Order not found");
  });
});

describe("invitations", () => {
  it("are single use", async () => {
    const inv = await call<{ code: string }>(invite, { token: a.owner.token, body: { expiresInHours: 1 } });
    const first = await signUp("joiner1");
    const second = await signUp("joiner2");
    expect((await call(join, { token: first.token, body: { code: inv.body.code } })).status).toBe(200);
    const reuse = await call<{ code: string }>(join, { token: second.token, body: { code: inv.body.code } });
    expect(reuse.status).toBe(410);
    expect(reuse.body.code).toBe("INVITE_USED");
  });
  it("expire", async () => {
    const inv = await call<{ code: string }>(invite, { token: a.owner.token, body: { expiresInHours: 1 } });
    await adminDb().doc(`invitations/${sha256(inv.body.code)}`).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    const user = await signUp("late");
    const res = await call<{ code: string }>(join, { token: user.token, body: { code: inv.body.code } });
    expect(res.body.code).toBe("INVITE_EXPIRED");
  });
  it("reject invalid codes", async () => {
    const user = await signUp("guesser");
    const res = await call<{ code: string }>(join, { token: user.token, body: { code: "ZZZZZZ" } });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("INVITE_INVALID");
  });
});

describe("revocation", () => {
  it("a removed helper loses access on the very next request, including queued writes", async () => {
    const s = await makeStore("revoke");
    const orderId = newId();
    expect((await call(createOrder, { token: s.helper.token, body: { orderId } })).status).toBe(200);
    expect((await call(revoke, { token: s.owner.token, body: { uid: s.helper.uid } })).status).toBe(200);
    const queued = await call(patchOrder, {
      token: s.helper.token,
      params: { id: orderId },
      method: "PATCH",
      body: { actionId: newId(), actions: [{ type: "add_product", productId: "maggi-35g", quantity: 1, unit: null }] },
    });
    expect(queued.status).toBe(403);
    expect((await call(catalog, { token: s.helper.token })).status).toBe(403);
    // Owners cannot be removed through the helper-removal path, and cannot remove themselves.
    expect((await call(revoke, { token: s.owner.token, body: { uid: s.owner.uid } })).status).toBe(403);
  });
});
