import { Timestamp } from "firebase-admin/firestore";
import type { z } from "zod";
import { adminDb } from "../firebase-admin";
import { AppError } from "../errors";
import type { MemberContext, UserContext } from "../auth";
import { audit, col, invalidateCatalog, storeRef } from "./common";
import { createProductInTx } from "./inventory";
import { DEMO_CATALOG } from "@/lib/domain/demo-catalog";
import type { createStoreSchema, updateStoreSchema } from "@/lib/validation/schemas";

export async function getMe(user: UserContext) {
  const db = adminDb();
  const userSnap = await db.doc(`users/${user.uid}`).get();
  const storeId = userSnap.get("storeId") as string | undefined;
  if (!storeId) return { user: { uid: user.uid, email: user.email, displayName: user.name }, membership: null, store: null };
  const [memberSnap, storeSnap] = await Promise.all([db.doc(`stores/${storeId}/members/${user.uid}`).get(), storeRef(storeId).get()]);
  const member = memberSnap.data();
  const store = storeSnap.data();
  return {
    user: { uid: user.uid, email: user.email, displayName: member?.displayName ?? user.name },
    membership: member ? { storeId, role: member.role, status: member.status, displayName: member.displayName } : null,
    store:
      store && member?.status === "ACTIVE"
        ? {
            storeId,
            name: store.name,
            preferredLanguage: store.preferredLanguage,
            taxEnabled: Boolean(store.taxEnabled),
            address: store.address ?? null,
            contactNumber: store.contactNumber ?? null,
            gstin: store.gstin ?? null,
            isDemo: Boolean(store.isDemo),
          }
        : store
          ? { storeId, name: store.name }
          : null,
  };
}

export async function createStore(user: UserContext, input: z.infer<typeof createStoreSchema>) {
  const db = adminDb();
  const storeDoc = db.collection("stores").doc();
  const storeId = storeDoc.id;
  await db.runTransaction(async (tx) => {
    const userRef = db.doc(`users/${user.uid}`);
    const existing = await tx.get(userRef);
    if (existing.exists && existing.get("storeId")) {
      throw new AppError("ALREADY_MEMBER", "You already belong to a store");
    }
    const ts = Timestamp.now();
    tx.set(storeDoc, {
      storeId,
      name: input.storeName,
      ownerId: user.uid,
      preferredLanguage: input.preferredLanguage,
      currency: "INR",
      timeZone: "Asia/Kolkata",
      taxEnabled: false,
      nextOrderNumber: 1,
      nextReceiptNumber: 1,
      address: input.address ?? null,
      contactNumber: input.contactNumber ?? null,
      gstin: input.gstin ?? null,
      isDemo: false,
      createdAt: ts,
      updatedAt: ts,
    });
    tx.set(db.doc(`stores/${storeId}/members/${user.uid}`), {
      userId: user.uid,
      storeId,
      role: "OWNER",
      status: "ACTIVE",
      displayName: input.ownerName,
      email: user.email,
      createdAt: ts,
      revokedAt: null,
    });
    tx.set(userRef, { userId: user.uid, storeId, role: "OWNER", displayName: input.ownerName, email: user.email, createdAt: ts });
    audit(tx, storeId, { action: "STORE_CREATED", actorUid: user.uid, actorName: input.ownerName, targetType: "store", targetId: storeId });
    if (input.sampleCatalog) {
      for (const p of DEMO_CATALOG) {
        createProductInTx(tx, storeId, p, p.availableStockBaseUnits, { uid: user.uid, name: input.ownerName }, ts);
      }
    }
  });
  invalidateCatalog(storeId);
  return { storeId };
}

export async function updateStore(ctx: MemberContext, input: z.infer<typeof updateStoreSchema>) {
  const patch: Record<string, unknown> = { updatedAt: Timestamp.now() };
  for (const [k, v] of Object.entries(input)) if (v !== undefined) patch[k] = v;
  await adminDb().runTransaction(async (tx) => {
    tx.update(storeRef(ctx.storeId), patch);
    audit(tx, ctx.storeId, {
      action: "STORE_UPDATED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "store",
      targetId: ctx.storeId,
      details: { fields: Object.keys(input) },
    });
  });
  return { ok: true };
}

export async function updateProfile(ctx: MemberContext, displayName: string) {
  const db = adminDb();
  const batch = db.batch();
  batch.update(db.doc(`stores/${ctx.storeId}/members/${ctx.uid}`), { displayName });
  batch.update(db.doc(`users/${ctx.uid}`), { displayName });
  await batch.commit();
  return { ok: true };
}

export async function getUsageToday(ctx: MemberContext, date: string) {
  const snap = await col(ctx.storeId, "usage").doc(date).get();
  return snap.data() ?? { date };
}
