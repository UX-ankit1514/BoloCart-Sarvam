// Identity comes from a verified Firebase ID token; permissions come from the
// CURRENT store membership document, re-read on every request (never cached),
// so revocation takes effect on the very next request.
import type { Actor, Role } from "@/lib/domain/types";
import { adminAuth, adminDb } from "./firebase-admin";
import { AppError } from "./errors";

export interface UserContext {
  uid: string;
  email: string | null;
  name: string | null;
}

export interface MemberContext extends UserContext {
  storeId: string;
  role: Role;
  displayName: string;
  actor: Actor;
}

export async function verifyUser(req: Request): Promise<UserContext> {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw new AppError("UNAUTHENTICATED", "Sign in to continue");
  try {
    const decoded = await adminAuth().verifyIdToken(match[1]);
    return { uid: decoded.uid, email: decoded.email ?? null, name: (decoded.name as string | undefined) ?? null };
  } catch {
    throw new AppError("UNAUTHENTICATED", "Your session has expired. Please sign in again.");
  }
}

export async function loadMembership(uid: string): Promise<{ storeId: string; role: Role; displayName: string; status: string } | null> {
  const db = adminDb();
  const userSnap = await db.doc(`users/${uid}`).get();
  const storeId = userSnap.get("storeId") as string | undefined;
  if (!storeId) return null;
  const memberSnap = await db.doc(`stores/${storeId}/members/${uid}`).get();
  if (!memberSnap.exists) return null;
  return {
    storeId,
    role: memberSnap.get("role") as Role,
    displayName: (memberSnap.get("displayName") as string) ?? "",
    status: memberSnap.get("status") as string,
  };
}

export async function requireMember(req: Request, roles?: Role[]): Promise<MemberContext> {
  const user = await verifyUser(req);
  const membership = await loadMembership(user.uid);
  if (!membership) throw new AppError("NO_STORE", "Join or create a store first");
  if (membership.status !== "ACTIVE") throw new AppError("FORBIDDEN", "Your access to this store has been removed");
  if (roles && !roles.includes(membership.role)) throw new AppError("FORBIDDEN", "Only the store owner can do this");
  return {
    ...user,
    storeId: membership.storeId,
    role: membership.role,
    displayName: membership.displayName,
    actor: { uid: user.uid, role: membership.role, displayName: membership.displayName },
  };
}
