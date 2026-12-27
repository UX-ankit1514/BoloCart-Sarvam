// Firestore security rules (PRD §24.3) tested with the Firebase Emulator Suite.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, setDoc, updateDoc, where } from "firebase/firestore";

let env: RulesTestEnvironment;
const S = "rules-store-a";
const S2 = "rules-store-b";

beforeAll(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
  env = await initializeTestEnvironment({
    projectId: process.env.FIREBASE_PROJECT_ID ?? "demo-bolocart",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host, port: Number(port) },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `stores/${S}`), { name: "A" });
    await setDoc(doc(db, `stores/${S}/members/owner`), { role: "OWNER", status: "ACTIVE" });
    await setDoc(doc(db, `stores/${S}/members/helper`), { role: "HELPER", status: "ACTIVE" });
    await setDoc(doc(db, `stores/${S}/members/gone`), { role: "HELPER", status: "REVOKED" });
    await setDoc(doc(db, `stores/${S}/orders/mine`), { createdBy: "helper", status: "DRAFT" });
    await setDoc(doc(db, `stores/${S}/orders/theirs`), { createdBy: "owner", status: "DRAFT" });
    await setDoc(doc(db, `stores/${S}/orders/gones`), { createdBy: "gone", status: "DRAFT" });
    await setDoc(doc(db, `stores/${S}/products/p1`), { name: "Rice", availableStockBaseUnits: 1000 });
    await setDoc(doc(db, `stores/${S}/invoices/i1`), { totalPaise: 100 });
    await setDoc(doc(db, `stores/${S}/stockMovements/m1`), { productId: "p1" });
    await setDoc(doc(db, `stores/${S}/settings/invite`), { code: "ABC234" });
    await setDoc(doc(db, `stores/${S}/idempotency/k1`), { orderId: "mine" });
    await setDoc(doc(db, `stores/${S2}`), { name: "B" });
    await setDoc(doc(db, `stores/${S2}/members/other`), { role: "OWNER", status: "ACTIVE" });
    await setDoc(doc(db, "invitations/hash1"), { storeId: S });
    await setDoc(doc(db, "voiceSessions/v1"), { uid: "helper" });
    await setDoc(doc(db, "users/helper"), { storeId: S });
  });
});

afterAll(async () => {
  await env?.cleanup();
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe("reads", () => {
  it("helpers read only their own orders", async () => {
    await assertSucceeds(getDoc(doc(as("helper"), `stores/${S}/orders/mine`)));
    await assertFails(getDoc(doc(as("helper"), `stores/${S}/orders/theirs`)));
    await assertSucceeds(getDocs(query(collection(as("helper"), `stores/${S}/orders`), where("createdBy", "==", "helper"))));
    await assertFails(getDocs(collection(as("helper"), `stores/${S}/orders`)));
  });
  it("only the owner can load the queue of waiting orders", async () => {
    const queue = (uid: string) => query(collection(as(uid), `stores/${S}/orders`), where("status", "==", "PENDING_REVIEW"), orderBy("submittedAt", "asc"), limit(100));
    await assertSucceeds(getDocs(queue("owner")));
    for (const uid of ["helper", "gone", "other"]) await assertFails(getDocs(queue(uid)));
  });
  it("helpers cannot read stock, invoices, ledgers or invite codes", async () => {
    await assertFails(getDoc(doc(as("helper"), `stores/${S}/products/p1`)));
    await assertFails(getDoc(doc(as("helper"), `stores/${S}/invoices/i1`)));
    await assertFails(getDoc(doc(as("helper"), `stores/${S}/stockMovements/m1`)));
    await assertFails(getDoc(doc(as("helper"), `stores/${S}/settings/invite`)));
  });
  it("owners read their own store's business data", async () => {
    await assertSucceeds(getDoc(doc(as("owner"), `stores/${S}/orders/mine`)));
    await assertSucceeds(getDoc(doc(as("owner"), `stores/${S}/products/p1`)));
    await assertSucceeds(getDoc(doc(as("owner"), `stores/${S}/invoices/i1`)));
    await assertSucceeds(getDoc(doc(as("owner"), `stores/${S}/settings/invite`)));
  });
  it("no cross-store access", async () => {
    await assertFails(getDoc(doc(as("other"), `stores/${S}/orders/mine`)));
    await assertFails(getDoc(doc(as("other"), `stores/${S}/invoices/i1`)));
    await assertFails(getDoc(doc(as("other"), `stores/${S}`)));
  });
  it("revoked members can see their own membership status but nothing else", async () => {
    await assertSucceeds(getDoc(doc(as("gone"), `stores/${S}/members/gone`)));
    await assertFails(getDoc(doc(as("gone"), `stores/${S}/orders/gones`)));
    await assertFails(getDoc(doc(as("gone"), `stores/${S}`)));
  });
  it("backend-only collections are closed to clients", async () => {
    await assertFails(getDoc(doc(as("owner"), "invitations/hash1")));
    await assertFails(getDoc(doc(as("helper"), "voiceSessions/v1")));
    await assertFails(getDoc(doc(as("owner"), `stores/${S}/idempotency/k1`)));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), `stores/${S}/orders/mine`)));
  });
  it("users read only their own user doc", async () => {
    await assertSucceeds(getDoc(doc(as("helper"), "users/helper")));
    await assertFails(getDoc(doc(as("owner"), "users/helper")));
  });
});

describe("writes are always denied to clients", () => {
  it("helpers cannot change their role or orders", async () => {
    await assertFails(updateDoc(doc(as("helper"), `stores/${S}/members/helper`), { role: "OWNER" }));
    await assertFails(updateDoc(doc(as("helper"), `stores/${S}/orders/mine`), { status: "FINALIZED" }));
  });
  it("owners cannot write stock, invoices or ledgers directly", async () => {
    await assertFails(updateDoc(doc(as("owner"), `stores/${S}/products/p1`), { availableStockBaseUnits: 99999 }));
    await assertFails(setDoc(doc(as("owner"), `stores/${S}/invoices/i2`), { totalPaise: 1 }));
    await assertFails(setDoc(doc(as("owner"), `stores/${S}/stockMovements/m2`), { productId: "p1" }));
  });
  it("nobody can create stores or memberships from the client", async () => {
    await assertFails(setDoc(doc(as("intruder"), "stores/new"), { name: "x" }));
    await assertFails(setDoc(doc(as("intruder"), `stores/${S}/members/intruder`), { role: "OWNER", status: "ACTIVE" }));
  });
});
