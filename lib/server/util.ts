import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

// No 0/O, 1/I/L — easy to read aloud and type.
const INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function inviteCode(length = 6): string {
  let out = "";
  for (let i = 0; i < length; i++) out += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  return out;
}

export function normalizeInviteCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** YYYY-MM-DD in Asia/Kolkata. */
export function istDate(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Recursively convert Firestore Timestamps to epoch millis for JSON responses. */
export function serialize<T>(value: T): T {
  if (value instanceof Timestamp) return value.toMillis() as unknown as T;
  if (Array.isArray(value)) return value.map(serialize) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = serialize(v);
    return out as T;
  }
  return value;
}

export function receiptNumber(seq: number): string {
  return `BC-${String(seq).padStart(6, "0")}`;
}

export const ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;
