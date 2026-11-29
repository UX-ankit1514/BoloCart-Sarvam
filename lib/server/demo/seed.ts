// Demo-mode seed (emulators only). Idempotent: deterministic ids + a marker
// document, so container restarts never create duplicate records.
// All accounts and data are SYNTHETIC.
import { Timestamp } from "firebase-admin/firestore";
import { DEMO_CATALOG } from "@/lib/domain/demo-catalog";
import { adminAuth, adminDb } from "../firebase-admin";
import { getServerConfig } from "../config";
import { createProductInTx } from "../services/inventory";
import { sha256 } from "../util";

export const DEMO_STORE_ID = "demo-store";
export const DEMO_PASSWORD = "demo1234";
export const DEMO_INVITE_CODE = "KRN842";
const SEED_VERSION = 1;

export const DEMO_USERS = [
  { uid: "demo-owner", email: "owner@bolocart.demo", displayName: "Ramesh", role: "OWNER" as const },
  { uid: "demo-helper-1", email: "helper1@bolocart.demo", displayName: "Rahul", role: "HELPER" as const },
  { uid: "demo-helper-2", email: "helper2@bolocart.demo", displayName: "Amit", role: "HELPER" as const },
  { uid: "demo-newhelper", email: "newhelper@bolocart.demo", displayName: "Priya", role: null },
];

type SeedState = "pending" | "ready" | "error" | "skipped";
// Shared through globalThis: instrumentation and route handlers are separate module graphs.
const g = globalThis as typeof globalThis & { __bolocartSeed?: { status: SeedState; message?: string } };
g.__bolocartSeed ??= { status: "pending" };
const state = g.__bolocartSeed;
export const seedStatus = () => ({ ...state });

export async function ensureDemoSeed(): Promise<void> {
  const cfg = getServerConfig();
  if (cfg.mode !== "demo") {
    state.status = "skipped";
    return;
  }
  const db = adminDb();
  const marker = db.doc("_meta/demoSeed");
  const existing = await marker.get();
  if (existing.exists && existing.get("version") === SEED_VERSION) {
    state.status = "ready";
    return;
  }

  const auth = adminAuth();
  for (const u of DEMO_USERS) {
    try {
      await auth.getUser(u.uid);
    } catch {
      await auth.createUser({ uid: u.uid, email: u.email, password: DEMO_PASSWORD, displayName: u.displayName, emailVerified: true });
    }
  }

  await db.runTransaction(async (tx) => {
    const storeRef = db.doc(`stores/${DEMO_STORE_ID}`);
    const [storeSnap, markerSnap] = await Promise.all([tx.get(storeRef), tx.get(marker)]);
    if (markerSnap.exists && markerSnap.get("version") === SEED_VERSION) return;
    const ts = Timestamp.now();
    if (!storeSnap.exists) {
      tx.set(storeRef, {
        storeId: DEMO_STORE_ID,
        name: "Sharma Kirana Store",
        ownerId: "demo-owner",
        preferredLanguage: "hinglish",
        currency: "INR",
        timeZone: "Asia/Kolkata",
        taxEnabled: false,
        nextOrderNumber: 41,
        nextReceiptNumber: 1,
        address: "Demo address · synthetic data",
        contactNumber: null,
        gstin: null,
        isDemo: true,
        createdAt: ts,
        updatedAt: ts,
      });
      for (const u of DEMO_USERS) {
        if (!u.role) continue;
        tx.set(db.doc(`stores/${DEMO_STORE_ID}/members/${u.uid}`), {
          userId: u.uid,
          storeId: DEMO_STORE_ID,
          role: u.role,
          status: "ACTIVE",
          displayName: u.displayName,
          email: u.email,
          createdAt: ts,
          revokedAt: null,
        });
        tx.set(db.doc(`users/${u.uid}`), { userId: u.uid, storeId: DEMO_STORE_ID, role: u.role, displayName: u.displayName, email: u.email, createdAt: ts });
      }
      for (const p of DEMO_CATALOG) {
        createProductInTx(tx, DEMO_STORE_ID, p, p.availableStockBaseUnits, { uid: "demo-owner", name: "Ramesh" }, ts);
      }
      const hash = sha256(DEMO_INVITE_CODE);
      const expiresAt = Timestamp.fromMillis(ts.toMillis() + 30 * 24 * 3600_000);
      tx.set(db.doc(`invitations/${hash}`), {
        storeId: DEMO_STORE_ID,
        storeName: "Sharma Kirana Store",
        role: "HELPER",
        status: "ACTIVE",
        createdBy: "demo-owner",
        createdAt: ts,
        expiresAt,
        usedBy: null,
        usedAt: null,
      });
      tx.set(db.doc(`stores/${DEMO_STORE_ID}/settings/invite`), { code: DEMO_INVITE_CODE, codeHash: hash, status: "ACTIVE", createdAt: ts, expiresAt, createdBy: "demo-owner" });
    }
    tx.set(marker, { version: SEED_VERSION, seededAt: ts });
  });
  state.status = "ready";
}

/** Background seeding with retries (emulator may still be starting). */
export function startDemoSeed() {
  if (getServerConfig().mode !== "demo") {
    state.status = "skipped";
    return;
  }
  let attempt = 0;
  const run = async () => {
    attempt++;
    try {
      await ensureDemoSeed();
      console.log(JSON.stringify({ level: "info", msg: "demo seed ready", attempt }));
    } catch (err) {
      state.status = attempt >= 90 ? "error" : "pending";
      state.message = err instanceof Error ? err.message : String(err);
      if (attempt < 90) setTimeout(run, 2_000);
      else console.error(JSON.stringify({ level: "error", msg: "demo seed failed", error: state.message }));
    }
  };
  void run();
}
