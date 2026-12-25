"use client";
import { clientAuth } from "./firebase";

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: Record<string, unknown>,
    public readonly fields?: { path: string; message: string }[],
    public readonly requestId?: string,
  ) {
    super(message);
  }
  get isNetwork() {
    return this.code === "NETWORK";
  }
}

interface ApiOptions {
  method?: string;
  /** Plain values are sent as JSON, FormData as multipart. */
  body?: unknown;
  signal?: AbortSignal;
}

async function send(path: string, opts: ApiOptions): Promise<Response> {
  const user = clientAuth().currentUser;
  const token = user ? await user.getIdToken().catch(() => null) : null;
  const form = opts.body instanceof FormData ? opts.body : null;
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts.body !== undefined && !form ? { "Content-Type": "application/json" } : {}),
      },
      body: form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      cache: "no-store",
      signal: opts.signal,
    });
  } catch {
    throw new ApiError("NETWORK", "You appear to be offline. Your work is saved on this device.", 0);
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(
      (data.code as string) ?? "INTERNAL",
      (data.message as string) ?? "Something went wrong",
      res.status,
      data.details as Record<string, unknown> | undefined,
      data.fields as { path: string; message: string }[] | undefined,
      data.requestId as string | undefined,
    );
  }
  return res;
}

export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const res = await send(path, opts);
  return (await res.json().catch(() => ({}))) as T;
}

/** For responses that are read while they arrive (spoken replies). */
export async function apiStream(path: string, opts: ApiOptions = {}): Promise<ReadableStream<Uint8Array>> {
  const { body } = await send(path, opts);
  if (!body) throw new ApiError("INTERNAL", "Empty response", 500);
  return body;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}
