// Fixed-window in-memory rate limiter. Single-instance only (documented limitation).
import { AppError } from "./errors";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

export function hit(key: string, limit: number, windowMs: number): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    lastSweep = now;
  }
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count++;
  return { allowed: bucket.count <= limit, remaining: Math.max(0, limit - bucket.count), resetAt: bucket.resetAt };
}

export function enforce(key: string, limit: number, windowMs: number, message = "Too many requests. Please wait a moment and try again.") {
  const result = hit(key, limit, windowMs);
  if (!result.allowed) {
    throw new AppError("RATE_LIMITED", message, { retryAfterSeconds: Math.ceil((result.resetAt - Date.now()) / 1000) });
  }
}

export function resetRateLimits() {
  buckets.clear();
}
