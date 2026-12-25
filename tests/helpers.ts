// Shared helpers for emulator-backed tests. Requires FIRESTORE_EMULATOR_HOST and
// FIREBASE_AUTH_EMULATOR_HOST (set automatically by `firebase emulators:exec`).
import { randomUUID } from "node:crypto";

process.env.APP_MODE = "demo";
process.env.FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID ?? "demo-bolocart";
process.env.DEMO_SEED = "off";

export const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const realFetch = globalThis.fetch;

export const newId = () => randomUUID().replace(/-/g, "");

export interface TestUser {
  uid: string;
  email: string;
  token: string;
}

export async function signUp(name: string): Promise<TestUser> {
  const email = `${name}-${newId().slice(0, 8)}@test.bolocart`;
  const res = await realFetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "test-password-123", displayName: name, returnSecureToken: true }),
  });
  const json = (await res.json()) as { idToken: string; localId: string };
  if (!json.idToken) throw new Error(`signUp failed: ${JSON.stringify(json)}`);
  return { uid: json.localId, email, token: json.idToken };
}

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

export async function call<T = Record<string, unknown>>(
  handler: Handler,
  opts: { token?: string | null; body?: unknown; params?: Record<string, string>; method?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: T }> {
  const req = new Request("http://localhost/api/test", {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers: {
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      "x-forwarded-for": `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
      ...opts.headers,
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) });
  return { status: res.status, body: (await res.json()) as T };
}

/** Multipart request (voice turns). */
export async function callForm<T = Record<string, unknown>>(handler: Handler, opts: { token: string; fields: Record<string, string | number>; audio?: Uint8Array<ArrayBuffer> }): Promise<{ status: number; body: T }> {
  const form = new FormData();
  for (const [k, v] of Object.entries(opts.fields)) form.set(k, String(v));
  if (opts.audio) form.set("audio", new Blob([opts.audio], { type: "audio/wav" }), "turn.wav");
  const res = await handler(new Request("http://localhost/api/voice/turn", { method: "POST", headers: { authorization: `Bearer ${opts.token}` }, body: form }), { params: Promise.resolve({}) });
  return { status: res.status, body: (await res.json()) as T };
}
