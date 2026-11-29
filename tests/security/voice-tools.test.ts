// Bolna tool-callback security: shared secret + server-minted session binding,
// expiry, revocation, duplicate callbacks, invalid AI output. The Bolna mint API
// is stubbed (no external calls, no credentials).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import "../helpers";
import { call, newId } from "../helpers";
import { makeStore, type StoreFixture } from "../integration/fixture";
import { resetServerConfig } from "@/lib/server/config";
import { adminDb } from "@/lib/server/firebase-admin";
import { Timestamp } from "firebase-admin/firestore";

const SECRET = "test-tool-secret-0123456789abcdef";
let s: StoreFixture;
let orderId: string;
let sessionToken: string;
let sessionId: string;
let tool: typeof import("@/app/api/voice/tools/[tool]/route").POST;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  process.env.BOLNA_API_KEY = "bn-test";
  process.env.BOLNA_AGENT_ID = "agent-test";
  process.env.BOLNA_TOOL_AUTH_SECRET = SECRET;
  process.env.VOICE_PROVIDER = "bolna";
  resetServerConfig();
  s = await makeStore("voice");
  const { POST: createOrder } = await import("@/app/api/orders/route");
  orderId = newId();
  await call(createOrder, { token: s.helper.token, body: { orderId } });

  // Stub only the Bolna mint call and capture the server-built user_data.
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/web-call/session")) {
      const body = JSON.parse(String(init?.body));
      sessionToken = body.user_data.session_token;
      return new Response(JSON.stringify({ run_id: "run-1", agent_id: "agent-test", expires_in: 120 }), { status: 200 });
    }
    return realFetch(input, init);
  });
  const { POST: mint } = await import("@/app/api/voice/session/route");
  const res = await call<{ sessionId: string }>(mint, { token: s.helper.token, body: { target: "order", targetId: orderId, language: "hi", user_data: { session_token: "client-forged" } } });
  expect(res.status).toBe(200);
  sessionId = res.body.sessionId;
  tool = (await import("@/app/api/voice/tools/[tool]/route")).POST;
});

afterAll(() => {
  vi.unstubAllGlobals();
  delete process.env.VOICE_PROVIDER;
  delete process.env.BOLNA_API_KEY;
  delete process.env.BOLNA_AGENT_ID;
  delete process.env.BOLNA_TOOL_AUTH_SECRET;
  resetServerConfig();
});

const actions = JSON.stringify([{ type: "add_items", items: [{ product_query: "chawal", quantity: 0.5, unit: "kg" }] }]);

describe("voice tool callbacks", () => {
  it("the server builds user_data itself (client values ignored)", () => {
    expect(sessionToken).toBeTruthy();
    expect(sessionToken).not.toBe("client-forged");
  });

  it("rejects a missing or wrong shared secret", async () => {
    const res = await call(tool, { params: { tool: "apply_order_actions" }, body: { session_token: sessionToken, actions } });
    expect(res.status).toBe(401);
    const wrong = await call(tool, { params: { tool: "apply_order_actions" }, headers: { authorization: "Bearer nope" }, body: { session_token: sessionToken, actions } });
    expect(wrong.status).toBe(401);
  });

  it("rejects an unknown session token", async () => {
    const res = await call<{ code: string }>(tool, { params: { tool: "apply_order_actions" }, headers: { authorization: `Bearer ${SECRET}` }, body: { session_token: "x".repeat(43), actions } });
    expect(res.body.code).toBe("VOICE_SESSION_INVALID");
  });

  it("applies valid AI actions to the bound draft through the same validation", async () => {
    const res = await call<{ status: string; current_total_paise: number }>(tool, {
      params: { tool: "apply_order_actions" },
      headers: { authorization: `Bearer ${SECRET}` },
      body: { session_token: sessionToken, actions, heard_text: "aadha kilo chawal" },
    });
    expect(res.status).toBe(200);
    expect(res.body.current_total_paise).toBe(10_000);
  });

  it("accepts the agent's quote-free command through the same parser", async () => {
    const res = await call<{ status: string; current_total_paise: number }>(tool, {
      params: { tool: "apply_order_actions" },
      headers: { authorization: `Bearer ${SECRET}` },
      body: { session_token: sessionToken, command: "ek Diet Coke", heard_text: "ek diet coke" },
    });
    expect(res.status).toBe(200);
    expect(res.body.current_total_paise).toBe(15_000);
  });

  it("applies a duplicate callback only once", async () => {
    const body = { session_token: sessionToken, actions, heard_text: "aadha kilo chawal" };
    const first = await call<{ status: string }>(tool, { params: { tool: "apply_order_actions" }, headers: { authorization: `Bearer ${SECRET}` }, body });
    expect(first.status).toBe(200);
    const dup = await call<{ status: string }>(tool, { params: { tool: "apply_order_actions" }, headers: { authorization: `Bearer ${SECRET}` }, body });
    expect(dup.body.status).toBe("duplicate_ignored");
    const order = await adminDb().doc(`stores/${s.storeId}/orders/${orderId}`).get();
    const items = order.get("items") as { productId: string; quantityBaseUnits: number }[];
    expect(items.find((l) => l.productId === "rice-loose")?.quantityBaseUnits).toBe(1000); // two applied calls, the duplicate ignored
  });

  it("rejects invalid AI output and never lets voice approve prices", async () => {
    const bad = await call(tool, { params: { tool: "apply_order_actions" }, headers: { authorization: `Bearer ${SECRET}` }, body: { session_token: sessionToken, actions: "{not json" } });
    expect(bad.status).toBe(422);
    const sneaky = await call(tool, {
      params: { tool: "apply_order_actions" },
      headers: { authorization: `Bearer ${SECRET}` },
      body: { session_token: sessionToken, actions: JSON.stringify([{ type: "approve_override", lineId: "x" }]) },
    });
    expect(sneaky.status).toBe(422);
  });

  it("inventory tools are refused in a billing session", async () => {
    const res = await call(tool, { params: { tool: "prepare_stock_receipt" }, headers: { authorization: `Bearer ${SECRET}` }, body: { session_token: sessionToken, actions } });
    expect(res.status).toBe(403);
  });

  it("an expired session is rejected", async () => {
    await adminDb().doc(`voiceSessions/${sessionId}`).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
    const res = await call<{ code: string }>(tool, { params: { tool: "get_order_summary" }, headers: { authorization: `Bearer ${SECRET}` }, body: { session_token: sessionToken } });
    expect(res.body.code).toBe("VOICE_SESSION_INVALID");
  });
});
