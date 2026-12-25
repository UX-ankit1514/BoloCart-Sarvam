// The only place that talks to Sarvam. Native fetch, server-side key, bounded time and attempts.
// Errors are mapped to stable app codes; provider bodies, transcripts and keys are never logged.
import { AppError } from "../errors";
import { getServerConfig } from "../config";

export function sarvamConfig() {
  const sarvam = getServerConfig().voice.sarvam;
  if (!sarvam) throw new AppError("VOICE_UNAVAILABLE", "Sarvam voice is not switched on here. Type the order or add items manually.");
  return sarvam;
}

/** Retry only answers that say "not now". A timeout may already be billed, so it is never repeated. */
const RETRYABLE = new Set([429, 502, 503]);

export async function sarvamFetch(path: string, init: () => RequestInit, opts: { timeoutMs: number; attempts?: number; signal?: AbortSignal }): Promise<Response> {
  const { apiKey, baseUrl } = sarvamConfig();
  const attempts = opts.attempts ?? 2;
  for (let attempt = 1; ; attempt++) {
    const req = init();
    const timeout = AbortSignal.timeout(opts.timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        ...req,
        headers: { ...req.headers, "api-subscription-key": apiKey },
        signal: opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout,
        redirect: "error",
      });
    } catch {
      if (timeout.aborted) throw new AppError("VOICE_TIMEOUT", "Voice took too long. Your order is unchanged. Try again or type it.");
      throw new AppError("VOICE_BUSY", "Couldn't reach the voice service. Your order is unchanged. Try again or type it.");
    }
    if (res.ok) return res;
    const code = await errorCode(res);
    // An exhausted seat budget is also a 429, but waiting never clears it.
    if (res.status === 402 || code === "seat_budget_exhausted_error" || code === "insufficient_quota_error") {
      throw new AppError("VOICE_QUOTA", "Voice credits have run out. Typing and manual entry still work.");
    }
    if (RETRYABLE.has(res.status) && attempt < attempts) {
      const after = Number(res.headers.get("retry-after"));
      await new Promise((r) => setTimeout(r, Math.min(1500, Number.isFinite(after) && after > 0 ? after * 1000 : 350 * attempt)));
      continue;
    }
    console.warn(JSON.stringify({ level: "warn", msg: "sarvam request failed", path, status: res.status, code }));
    if (res.status === 401 || res.status === 403) throw new AppError("VOICE_UNAVAILABLE", "Voice is not set up correctly. Type the order or add items manually.");
    if (RETRYABLE.has(res.status) || res.status >= 500) throw new AppError("VOICE_BUSY", "The voice service is busy. Your order is unchanged. Try again or type it.");
    throw new AppError("VOICE_UNAVAILABLE", "The voice service couldn't use that request. Type the order or add items manually.");
  }
}

async function errorCode(res: Response): Promise<string | undefined> {
  try {
    const body = JSON.parse((await res.text()).slice(0, 4_000)) as { error?: { code?: unknown } };
    return typeof body.error?.code === "string" ? body.error.code.slice(0, 60) : undefined;
  } catch {
    return undefined;
  }
}
