// Voice: (1) demo transcripts through the deterministic parser, (2) live Bolna
// web-call sessions bound to one user + one draft, (3) authenticated Bolna tool calls.
// Voice can only change the CURRENT DRAFT — never submit, approve or finalize.
import { Timestamp } from "firebase-admin/firestore";
import { parseTranscript } from "@/lib/domain/voice-parser";
import { searchCatalog, productLabel } from "@/lib/domain/catalog-match";
import { formatQuantity, SELL_UNIT_LABEL } from "@/lib/domain/units";
import { formatPaise } from "@/lib/domain/money";
import type { OrderAction } from "@/lib/domain/order-actions";
import { orderActionSchema } from "@/lib/validation/schemas";
import { canEditLines } from "@/lib/domain/order-state";
import { adminDb } from "../firebase-admin";
import { AppError, notFound } from "../errors";
import { loadMembership, type MemberContext } from "../auth";
import { getServerConfig } from "../config";
import { bumpUsage, col, loadCatalog, storeRef, toCatalogProduct, type OrderDoc } from "./common";
import { applyActions } from "./orders";
import { applyReceiptActions, type ReceiptDoc } from "./inventory";
import { randomToken, safeEqual, sha256, istDate } from "../util";
import { enforce } from "../rate-limit";
import { z } from "zod";

type Target = "order" | "receipt";

/** Demo / typed path: transcript → rule-based parser → same validated action engine. */
export async function processTranscript(
  ctx: MemberContext,
  input: { target: Target; targetId: string; transcript: string; actionId: string; source: string },
) {
  if (input.target === "receipt" && ctx.role !== "OWNER") throw new AppError("FORBIDDEN", "Only the owner can receive stock");
  const parsed = parseTranscript(input.transcript);
  const heard = { text: input.transcript, source: input.source };
  if (!parsed.actions.length) {
    bumpUsage(null, ctx.storeId, { voiceCommands: 1, voiceFailures: 1 });
    return { parsed, result: null, message: "I couldn't find any items in that. Try again or add items manually." };
  }
  const actions = parsed.actions.map((a) => orderActionSchema.parse(a)) as OrderAction[];
  const out =
    input.target === "order"
      ? await applyActions(ctx, input.targetId, { actionId: input.actionId, actions }, heard)
      : await applyReceiptActions(ctx, input.targetId, { actionId: input.actionId, actions }, heard);
  bumpUsage(null, ctx.storeId, { voiceCommands: 1, ...(out.result && out.result.status === "error" ? { voiceFailures: 1 } : {}) });
  return { parsed, result: out.result, replayed: out.replayed };
}

// ── Live Bolna sessions ─────────────────────────────────────────────────────

export async function createVoiceSession(ctx: MemberContext, input: { target: Target; targetId: string; language: "hi" | "en" }) {
  const cfg = getServerConfig();
  const bolna = cfg.voice.bolna;
  if (cfg.voice.provider !== "bolna" || !bolna) {
    throw new AppError("VOICE_UNAVAILABLE", "Live AI voice is not configured. Use demo voice or manual entry.");
  }
  if (input.target === "receipt" && ctx.role !== "OWNER") throw new AppError("FORBIDDEN", "Only the owner can receive stock");
  enforce(`voice:start:${ctx.uid}`, 6, 60_000, "Too many voice sessions. Wait a moment.");
  const db = adminDb();
  await assertEditableTarget(ctx, input.target, input.targetId);

  const token = randomToken(32);
  const sessionRef = db.collection("voiceSessions").doc();
  const usageRef = col(ctx.storeId, "usage").doc(istDate());
  const ts = Timestamp.now();
  const expiresAt = Timestamp.fromMillis(ts.toMillis() + (cfg.voice.maxSessionSeconds + 30) * 1000);

  await db.runTransaction(async (tx) => {
    const [usage, active] = await Promise.all([
      tx.get(usageRef),
      tx.get(db.collection("voiceSessions").where("uid", "==", ctx.uid).where("status", "==", "ACTIVE")),
    ]);
    if (((usage.get("voiceSessions") as number | undefined) ?? 0) >= cfg.voice.dailySessionLimit) {
      throw new AppError("RATE_LIMITED", "Today's voice limit for this store is reached. Manual entry still works.");
    }
    // One live session per user: close stale ones.
    for (const s of active.docs) tx.update(s.ref, { status: "ENDED", endedAt: ts, endReason: "superseded" });
    tx.set(sessionRef, {
      sessionId: sessionRef.id,
      tokenHash: sha256(token),
      uid: ctx.uid,
      storeId: ctx.storeId,
      role: ctx.role,
      target: input.target,
      targetId: input.targetId,
      mode: input.target === "order" ? "billing" : "inventory",
      status: "ACTIVE",
      createdAt: ts,
      expiresAt,
      endedAt: null,
      runId: null,
      commands: 0,
      failures: 0,
      lastPayloadHash: null,
      lastPayloadAt: null,
    });
    bumpUsage(tx, ctx.storeId, { voiceSessions: 1 });
  });

  const store = await storeRef(ctx.storeId).get();
  // user_data is built server-side; client-supplied user_data is ignored.
  const res = await fetch(`${bolna.baseUrl}/web-call/session`, {
    method: "POST",
    headers: { Authorization: `Bearer ${bolna.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      agent_id: bolna.agentId,
      user_data: {
        session_token: token,
        store_name: store.get("name") ?? "Store",
        mode: input.target === "order" ? "billing" : "inventory",
        agent_language: input.language,
      },
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res || !res.ok) {
    await sessionRef.update({ status: "ENDED", endedAt: Timestamp.now(), endReason: "mint_failed" });
    throw new AppError("VOICE_UNAVAILABLE", "The voice service is unavailable right now. Use manual entry and try again.");
  }
  const session = (await res.json()) as Record<string, unknown>;
  await sessionRef.update({ runId: typeof session.run_id === "string" ? session.run_id : null });
  return { sessionId: sessionRef.id, session, maxSeconds: cfg.voice.maxSessionSeconds };
}

export async function endVoiceSession(ctx: MemberContext, sessionId: string) {
  const ref = adminDb().collection("voiceSessions").doc(sessionId);
  const snap = await ref.get();
  if (!snap.exists || snap.get("uid") !== ctx.uid) throw notFound("Voice session");
  if (snap.get("status") === "ACTIVE") {
    const ts = Timestamp.now();
    const seconds = Math.max(0, Math.round((ts.toMillis() - (snap.get("createdAt") as Timestamp).toMillis()) / 1000));
    await ref.update({ status: "ENDED", endedAt: ts, endReason: "client" });
    bumpUsage(null, ctx.storeId, { voiceSecondsEstimated: seconds });
  }
  return { ok: true };
}

async function assertEditableTarget(ctx: MemberContext, target: Target, targetId: string) {
  if (target === "order") {
    const snap = await col(ctx.storeId, "orders").doc(targetId).get();
    const order = snap.data() as OrderDoc | undefined;
    if (!order || order.createdBy !== ctx.uid || !canEditLines(order, ctx.actor)) throw new AppError("INVALID_STATE", "Voice works only on your own editable draft");
  } else {
    const snap = await col(ctx.storeId, "stockReceipts").doc(targetId).get();
    const r = snap.data() as ReceiptDoc | undefined;
    if (!r || r.createdBy !== ctx.uid || r.status !== "DRAFT") throw new AppError("INVALID_STATE", "Voice works only on a draft stock receipt");
  }
}

// ── Bolna tool endpoint ─────────────────────────────────────────────────────

export const TOOL_NAMES = [
  "search_products",
  "apply_order_actions",
  "get_order_summary",
  "resolve_clarification",
  "undo_order_action",
  "prepare_stock_receipt",
  "get_stock_summary",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

const INVENTORY_TOOLS = new Set<ToolName>(["prepare_stock_receipt", "get_stock_summary"]);
const BILLING_TOOLS = new Set<ToolName>(["apply_order_actions", "get_order_summary", "resolve_clarification", "undo_order_action"]);

const toolBodySchema = z
  .object({
    session_token: z.string().min(20).max(200),
    command: z.string().max(600).optional(),
    actions: z.union([z.string().max(8000), z.array(z.unknown()).max(20)]).optional(),
    query: z.string().max(100).optional(),
    heard_text: z.string().max(600).optional(),
    choice: z.string().max(100).optional(),
  })
  .passthrough();

export function verifyToolSecret(req: Request) {
  const cfg = getServerConfig();
  const secret = cfg.voice.bolna?.toolSecret;
  if (!secret) throw new AppError("VOICE_UNAVAILABLE", "Voice tools are disabled");
  const header = req.headers.get("authorization") ?? "";
  const provided = header.replace(/^Bearer\s+/i, "");
  if (!provided || !safeEqual(provided, secret)) throw new AppError("UNAUTHENTICATED", "Invalid tool credentials");
}

export async function handleTool(tool: ToolName, rawBody: unknown) {
  const body = toolBodySchema.parse(rawBody);
  const db = adminDb();
  const sessionSnap = await db.collection("voiceSessions").where("tokenHash", "==", sha256(body.session_token)).limit(1).get();
  const sessionDoc = sessionSnap.docs[0];
  if (!sessionDoc) throw new AppError("VOICE_SESSION_INVALID", "Unknown voice session");
  const s = sessionDoc.data();
  if (s.status !== "ACTIVE") throw new AppError("VOICE_SESSION_INVALID", "This voice session has ended");
  if ((s.expiresAt as Timestamp).toMillis() < Date.now()) {
    await sessionDoc.ref.update({ status: "ENDED", endedAt: Timestamp.now(), endReason: "expired" });
    throw new AppError("VOICE_SESSION_INVALID", "This voice session has expired");
  }
  // Revocation check on every callback — the session's role is not trusted on its own.
  const membership = await loadMembership(s.uid);
  if (!membership || membership.status !== "ACTIVE" || membership.storeId !== s.storeId) {
    await sessionDoc.ref.update({ status: "REVOKED", endedAt: Timestamp.now() });
    throw new AppError("VOICE_SESSION_INVALID", "Access to this store was removed");
  }
  enforce(`voice:tool:${sessionDoc.id}`, 40, 60_000);
  if (s.mode === "billing" && INVENTORY_TOOLS.has(tool)) throw new AppError("FORBIDDEN", "This tool is not available while billing");
  if (s.mode === "inventory" && BILLING_TOOLS.has(tool)) throw new AppError("FORBIDDEN", "This tool is not available while receiving stock");

  const ctx: MemberContext = {
    uid: s.uid,
    email: null,
    name: null,
    storeId: s.storeId,
    role: membership.role,
    displayName: membership.displayName,
    actor: { uid: s.uid, role: membership.role, displayName: membership.displayName },
  };

  if (tool === "search_products") {
    const catalog = (await loadCatalog(ctx.storeId)).map(toCatalogProduct);
    const hits = searchCatalog(body.query ?? "", catalog, 6);
    return {
      status: "success",
      products: hits.map((p) => ({ name: productLabel(p), price: `${formatPaise(p.sellingPricePaise)} per ${SELL_UNIT_LABEL[p.sellUnit]}` })),
    };
  }

  if (tool === "get_order_summary" || tool === "get_stock_summary") {
    return summarize(ctx, s.target, s.targetId);
  }

  // Duplicate provider callbacks: identical payload within 3 s is applied once.
  const payloadHash = sha256(JSON.stringify([tool, body.command ?? null, body.actions ?? null, body.choice ?? null, body.query ?? null]));
  const lastAt = s.lastPayloadAt as Timestamp | null;
  if (s.lastPayloadHash === payloadHash && lastAt && Date.now() - lastAt.toMillis() < 3_000) {
    return { ...(await summarize(ctx, s.target, s.targetId)), status: "duplicate_ignored" };
  }

  let actions: OrderAction[];
  if (tool === "undo_order_action") actions = [{ type: "undo" }];
  else if (tool === "resolve_clarification") {
    actions = [{ type: "resolve_clarification", product_query: body.choice ?? body.query ?? null }];
  } else if (body.command && body.command.trim()) {
    // Quote-free natural command from the agent → the same deterministic parser as demo voice.
    actions = parseTranscript(body.command).actions;
    if (!actions.length) throw new AppError("VALIDATION_FAILED", "No items found in the command");
  } else {
    actions = parseToolActions(body.actions);
    // Voice may never approve prices: strip owner review actions defensively.
    actions = actions.filter((a) => !["approve_override", "reject_override", "set_rate", "ack_unusual_quantity"].includes(a.type));
    if (!actions.length) throw new AppError("VALIDATION_FAILED", "No valid actions");
  }
  const heard = body.heard_text ? { text: body.heard_text, source: "bolna" } : undefined;
  const actionId = `v${sessionDoc.id.slice(0, 10)}${Date.now().toString(36)}`;
  try {
    const out =
      s.target === "order"
        ? await applyActions(ctx, s.targetId, { actionId, actions }, heard)
        : await applyReceiptActions(ctx, s.targetId, { actionId, actions }, heard);
    await sessionDoc.ref.update({ lastPayloadHash: payloadHash, lastPayloadAt: Timestamp.now(), commands: (s.commands ?? 0) + 1 });
    bumpUsage(null, ctx.storeId, { voiceCommands: 1 });
    return out.result ?? { status: "no_change" };
  } catch (err) {
    await sessionDoc.ref.update({ failures: (s.failures ?? 0) + 1 });
    bumpUsage(null, ctx.storeId, { voiceCommands: 1, voiceFailures: 1 });
    throw err;
  }
}

function parseToolActions(raw: unknown): OrderAction[] {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new AppError("VALIDATION_FAILED", "actions must be a JSON array");
    }
  }
  // Accept the PRD §17.1 shape {intent, items:[...]} as well as an action array.
  if (value && typeof value === "object" && !Array.isArray(value) && "items" in value) {
    value = [{ type: "add_items", items: (value as { items: unknown }).items }];
  }
  if (!Array.isArray(value)) throw new AppError("VALIDATION_FAILED", "actions must be a JSON array");
  const parsed = z.array(orderActionSchema).max(20).safeParse(value);
  if (!parsed.success) throw new AppError("VALIDATION_FAILED", "Invalid action payload", { issues: parsed.error.issues.slice(0, 5).map((i) => i.message) });
  return parsed.data as OrderAction[];
}

async function summarize(ctx: MemberContext, target: Target, targetId: string) {
  if (target === "order") {
    const snap = await col(ctx.storeId, "orders").doc(targetId).get();
    const o = snap.data() as OrderDoc | undefined;
    if (!o) throw notFound("Order");
    return {
      status: "success",
      item_count: o.itemCount,
      current_total_paise: o.estimatedTotalPaise,
      items: o.items.map((l) => ({
        name: l.productName ? productLabel({ name: l.productName, variant: l.variant }) : l.query,
        quantity: l.productId ? formatQuantity(l.quantityBaseUnits, l.baseUnit, l.sellUnit) : "unresolved",
        needs_clarification: Boolean(l.unresolved),
      })),
      speak: `${o.itemCount} items, total ${Math.round(o.estimatedTotalPaise / 100)} rupaye.`,
    };
  }
  const snap = await col(ctx.storeId, "stockReceipts").doc(targetId).get();
  const r = snap.data() as ReceiptDoc | undefined;
  if (!r) throw notFound("Receipt");
  return {
    status: "success",
    item_count: r.lines.length,
    items: r.lines.map((l) => ({
      name: l.productName ? productLabel({ name: l.productName, variant: l.variant }) : l.query,
      quantity: l.productId ? formatQuantity(l.quantityBaseUnits, l.baseUnit, l.sellUnit) : "unresolved",
    })),
  };
}
