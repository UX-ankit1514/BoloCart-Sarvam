// Helper invitations (PRD FR-AUTH-03) and access revocation (FR-AUTH-04).
// Codes are 6 characters from a 31-symbol alphabet (~887M combinations), looked up by
// SHA-256 hash, single-use, expiring and revocable; redemption is rate-limited.
import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { AppError } from "../errors";
import type { MemberContext, UserContext } from "../auth";
import { audit, col, storeRef } from "./common";
import { inviteCode, normalizeInviteCode, sha256 } from "../util";
import { enforce } from "../rate-limit";

const inviteSettingsRef = (storeId: string) => col(storeId, "settings").doc("invite");

export async function createInvite(ctx: MemberContext, expiresInHours: number) {
  const db = adminDb();
  const code = inviteCode();
  const hash = sha256(code);
  const ts = Timestamp.now();
  const expiresAt = Timestamp.fromMillis(ts.toMillis() + expiresInHours * 3600_000);
  await db.runTransaction(async (tx) => {
    const store = await tx.get(storeRef(ctx.storeId));
    const current = await tx.get(inviteSettingsRef(ctx.storeId));
    // One active code per store: generating a new one revokes the previous code.
    const prevHash = current.get("codeHash") as string | undefined;
    if (prevHash && current.get("status") === "ACTIVE") {
      tx.set(db.doc(`invitations/${prevHash}`), { status: "REVOKED", revokedAt: ts }, { merge: true });
    }
    tx.set(db.doc(`invitations/${hash}`), {
      storeId: ctx.storeId,
      storeName: store.get("name"),
      role: "HELPER",
      status: "ACTIVE",
      createdBy: ctx.uid,
      createdAt: ts,
      expiresAt,
      usedBy: null,
      usedAt: null,
    });
    // Owner-only copy so the team screen can show the active code (rules: owner read only).
    tx.set(inviteSettingsRef(ctx.storeId), { code, codeHash: hash, status: "ACTIVE", createdAt: ts, expiresAt, createdBy: ctx.uid });
    audit(tx, ctx.storeId, {
      action: "INVITE_CREATED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "invitation",
      targetId: hash.slice(0, 12),
      details: { expiresInHours },
    });
  });
  return { code, expiresAt: expiresAt.toMillis() };
}

export async function revokeInvite(ctx: MemberContext) {
  const db = adminDb();
  await db.runTransaction(async (tx) => {
    const current = await tx.get(inviteSettingsRef(ctx.storeId));
    const hash = current.get("codeHash") as string | undefined;
    if (!hash || current.get("status") !== "ACTIVE") throw new AppError("NOT_FOUND", "No active invitation code");
    const ts = Timestamp.now();
    tx.set(db.doc(`invitations/${hash}`), { status: "REVOKED", revokedAt: ts }, { merge: true });
    tx.set(inviteSettingsRef(ctx.storeId), { status: "REVOKED", revokedAt: ts }, { merge: true });
    audit(tx, ctx.storeId, { action: "INVITE_REVOKED", actorUid: ctx.uid, actorName: ctx.displayName, targetType: "invitation", targetId: hash.slice(0, 12) });
  });
  return { ok: true };
}

function guard(user: UserContext, ip: string) {
  // Guessing protection: per user and per IP.
  enforce(`join:u:${user.uid}`, 8, 10 * 60_000, "Too many attempts. Wait 10 minutes and try again.");
  enforce(`join:ip:${ip}`, 30, 10 * 60_000, "Too many attempts from this network. Wait and try again.");
}

function checkInvite(data: FirebaseFirestore.DocumentData | undefined) {
  if (!data) throw new AppError("INVITE_INVALID", "This invitation code is not valid");
  if (data.status === "USED") throw new AppError("INVITE_USED", "This invitation code has already been used");
  if (data.status === "REVOKED") throw new AppError("INVITE_REVOKED", "This invitation code was revoked by the owner");
  if ((data.expiresAt as Timestamp).toMillis() <= Date.now()) throw new AppError("INVITE_EXPIRED", "This invitation code has expired");
}

export async function previewInvite(user: UserContext, ip: string, rawCode: string) {
  guard(user, ip);
  const code = normalizeInviteCode(rawCode);
  const snap = await adminDb().doc(`invitations/${sha256(code)}`).get();
  checkInvite(snap.data());
  return { storeName: snap.get("storeName") as string, role: "HELPER", expiresAt: (snap.get("expiresAt") as Timestamp).toMillis() };
}

export async function redeemInvite(user: UserContext, ip: string, rawCode: string, displayName?: string) {
  guard(user, ip);
  const db = adminDb();
  const code = normalizeInviteCode(rawCode);
  const hash = sha256(code);
  const name = (displayName || user.name || user.email?.split("@")[0] || "Helper").slice(0, 40);
  const result = await db.runTransaction(async (tx) => {
    const inviteRef = db.doc(`invitations/${hash}`);
    const userRef = db.doc(`users/${user.uid}`);
    const [invite, userSnap] = await Promise.all([tx.get(inviteRef), tx.get(userRef)]);
    checkInvite(invite.data());
    const storeId = invite.get("storeId") as string;
    const existingStore = userSnap.get("storeId") as string | undefined;
    const memberRef = db.doc(`stores/${storeId}/members/${user.uid}`);
    const memberSnap = await tx.get(memberRef);
    if (existingStore) {
      // Allow re-joining only the same store after removal.
      const oldMember = existingStore === storeId ? memberSnap : await tx.get(db.doc(`stores/${existingStore}/members/${user.uid}`));
      if (oldMember.get("status") === "ACTIVE") throw new AppError("ALREADY_MEMBER", "You already belong to a store");
      if (existingStore !== storeId && oldMember.get("role") === "OWNER") {
        throw new AppError("ALREADY_MEMBER", "Store owners cannot join another store");
      }
    }
    const ts = Timestamp.now();
    tx.set(memberRef, {
      userId: user.uid,
      storeId,
      role: "HELPER",
      status: "ACTIVE",
      displayName: name,
      email: user.email,
      createdAt: memberSnap.get("createdAt") ?? ts,
      rejoinedAt: memberSnap.exists ? ts : null,
      revokedAt: null,
    });
    tx.set(userRef, { userId: user.uid, storeId, role: "HELPER", displayName: name, email: user.email, createdAt: ts });
    tx.update(inviteRef, { status: "USED", usedBy: user.uid, usedAt: ts });
    tx.set(inviteSettingsRef(storeId), { status: "USED", usedBy: user.uid, usedAt: ts }, { merge: true });
    audit(tx, storeId, { action: "MEMBER_JOINED", actorUid: user.uid, actorName: name, targetType: "member", targetId: user.uid });
    return { storeId, storeName: invite.get("storeName") as string };
  });
  return result;
}

export async function revokeMember(ctx: MemberContext, uid: string) {
  if (uid === ctx.uid) throw new AppError("FORBIDDEN", "You cannot remove yourself");
  const db = adminDb();
  await db.runTransaction(async (tx) => {
    const memberRef = db.doc(`stores/${ctx.storeId}/members/${uid}`);
    const member = await tx.get(memberRef);
    if (!member.exists) throw new AppError("NOT_FOUND", "Member not found");
    if (member.get("role") !== "HELPER") throw new AppError("FORBIDDEN", "Only helpers can be removed");
    if (member.get("status") === "REVOKED") return;
    const sessions = await tx.get(
      db.collection("voiceSessions").where("uid", "==", uid).where("storeId", "==", ctx.storeId).where("status", "==", "ACTIVE"),
    );
    const ts = Timestamp.now();
    tx.update(memberRef, { status: "REVOKED", revokedAt: ts, revokedBy: ctx.uid });
    // Active voice sessions can no longer mutate store data.
    for (const s of sessions.docs) tx.update(s.ref, { status: "REVOKED", endedAt: ts });
    audit(tx, ctx.storeId, {
      action: "MEMBER_REVOKED",
      actorUid: ctx.uid,
      actorName: ctx.displayName,
      targetType: "member",
      targetId: uid,
      details: { displayName: member.get("displayName") },
    });
  });
  return { ok: true };
}
