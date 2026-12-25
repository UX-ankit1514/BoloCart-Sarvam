// Route-handler wrapper: request id, payload cap, JSON parsing, zod validation,
// authentication/authorization, rate limiting and redacted error responses.
import { randomUUID } from "node:crypto";
import { ZodError, type ZodType } from "zod";
import type { Role } from "@/lib/domain/types";
import { ActionError } from "@/lib/domain/order-actions";
import { DiscountTooLargeError } from "@/lib/domain/pricing";
import { AppError } from "./errors";
import { requireMember, verifyUser, type MemberContext, type UserContext } from "./auth";
import { enforce } from "./rate-limit";
import { serialize } from "./util";

const MAX_BODY_BYTES = 64 * 1024;

type AuthMode = "none" | "user" | "member";

interface RouteOptions<B, A extends AuthMode> {
  auth: A;
  roles?: Role[];
  schema?: ZodType<B>;
  /** Requests per minute per authenticated user (or IP when unauthenticated). */
  perMinute?: number;
  /** Accept multipart/form-data up to this many bytes. Text fields become `body`, the file stays in `form`. */
  multipartMaxBytes?: number;
}

export interface HandlerContext<B, A extends AuthMode> {
  req: Request;
  body: B;
  params: Record<string, string>;
  requestId: string;
  ip: string;
  form: FormData | null;
  auth: A extends "member" ? MemberContext : A extends "user" ? UserContext : null;
}

type NextRouteContext = { params: Promise<Record<string, string | string[]>> };

export function route<B = undefined, A extends AuthMode = "member">(
  opts: RouteOptions<B, A>,
  handler: (ctx: HandlerContext<B, A>) => Promise<unknown>,
) {
  return async (req: Request, routeCtx?: NextRouteContext): Promise<Response> => {
    const requestId = randomUUID();
    const started = Date.now();
    const ip = clientIp(req);
    const path = new URL(req.url).pathname;
    let status = 200;
    let code: string | undefined;
    try {
      const rawParams = routeCtx ? await routeCtx.params : {};
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawParams ?? {})) params[k] = Array.isArray(v) ? v.join("/") : v;

      let auth: unknown = null;
      if (opts.auth === "member") auth = await requireMember(req, opts.roles);
      else if (opts.auth === "user") auth = await verifyUser(req);

      const limiterKey = auth && typeof auth === "object" && "uid" in auth ? `u:${(auth as UserContext).uid}` : `ip:${ip}`;
      enforce(`${limiterKey}:${req.method}:${routeKey(path)}`, opts.perMinute ?? 120, 60_000);

      let body: unknown = undefined;
      let form: FormData | null = null;
      if (opts.multipartMaxBytes) {
        const bytes = await readCapped(req, opts.multipartMaxBytes);
        form = await new Response(bytes, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData().catch(() => {
          throw new AppError("VALIDATION_FAILED", "Request body must be form data");
        });
        body = Object.fromEntries([...form].filter(([, v]) => typeof v === "string"));
      } else if (req.method !== "GET" && req.method !== "HEAD") {
        const text = new TextDecoder().decode(await readCapped(req, MAX_BODY_BYTES));
        if (text) {
          try {
            body = JSON.parse(text);
          } catch {
            throw new AppError("VALIDATION_FAILED", "Request body must be valid JSON");
          }
        }
      }
      if (opts.schema) body = opts.schema.parse(body ?? {});

      const result = await handler({ req, body: body as B, params, requestId, ip, form, auth } as HandlerContext<B, A>);
      if (result instanceof Response) {
        status = result.status;
        result.headers.set("x-request-id", requestId);
        return result;
      }
      return json(serialize(result ?? { ok: true }), 200, requestId);
    } catch (err) {
      const mapped = mapError(err);
      status = mapped.status;
      code = mapped.body.code;
      if (status >= 500) console.error(JSON.stringify({ level: "error", requestId, path, code, error: err instanceof Error ? err.message : String(err) }));
      return json({ ...mapped.body, requestId }, mapped.status, requestId);
    } finally {
      console.log(JSON.stringify({ level: "info", requestId, method: req.method, path: routeKey(path), status, code, ms: Date.now() - started }));
    }
  };
}

/** Stops reading as soon as the limit is passed, so an oversized upload is never held in memory. */
async function readCapped(req: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new AppError("PAYLOAD_TOO_LARGE", "Request is too large");
  if (Number(req.headers.get("content-length")) > maxBytes) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

function json(body: unknown, status: number, requestId: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-request-id": requestId },
  });
}

function mapError(err: unknown): { status: number; body: { code: string; message: string; details?: unknown; fields?: unknown } } {
  if (err instanceof AppError) return { status: err.status, body: { code: err.code, message: err.message, details: err.details } };
  if (err instanceof ZodError) {
    return {
      status: 422,
      body: {
        code: "VALIDATION_FAILED",
        message: "Some fields are invalid",
        fields: err.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })),
      },
    };
  }
  if (err instanceof DiscountTooLargeError) {
    return { status: 422, body: { code: "VALIDATION_FAILED", message: err.message, details: { maxPaise: err.maxPaise } } };
  }
  if (err instanceof ActionError) {
    const status = err.code === "FORBIDDEN" ? 403 : 422;
    return { status, body: { code: err.code === "FORBIDDEN" ? "FORBIDDEN" : "VALIDATION_FAILED", message: err.message } };
  }
  return { status: 500, body: { code: "INTERNAL", message: "Something went wrong. Please try again." } };
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "local";
}

/** Collapse ids in paths so rate-limit keys and logs never contain identifiers. */
function routeKey(path: string): string {
  return path
    .split("/")
    .map((seg) => (/^[A-Za-z0-9_-]{12,}$/.test(seg) ? ":id" : seg))
    .join("/");
}
