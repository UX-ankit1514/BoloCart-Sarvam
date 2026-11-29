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

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const user = clientAuth().currentUser;
  const token = user ? await user.getIdToken().catch(() => null) : null;
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("NETWORK", "You appear to be offline. Your work is saved on this device.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      (data.code as string) ?? "INTERNAL",
      (data.message as string) ?? "Something went wrong",
      res.status,
      data.details as Record<string, unknown> | undefined,
      data.fields as { path: string; message: string }[] | undefined,
      data.requestId as string | undefined,
    );
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}
