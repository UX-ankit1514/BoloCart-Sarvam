// One voice turn = one recording → Saaras → Sarvam 105B → the same validated draft edit as a tap.
//
// Safety model
//  • The turn id is the operation id. It is claimed in Firestore before anything is paid for, so a
//    retry or a double tap returns the first outcome instead of buying and applying it twice.
//  • A turn is bound to one user, one draft and one revision. If the draft is edited, sent or the
//    helper is removed while Sarvam is working, the late result is refused.
//  • The draft edit and the turn's outcome commit in one transaction. Provider calls happen outside it.
//  • Voice edits drafts only. It cannot send, finalize, approve a price, confirm stock or share.
// Turns are stored in `voiceSessions` (backend only), so removing a helper also stops their turn.
import { Timestamp, type DocumentReference, type Transaction } from "firebase-admin/firestore";
import type { z } from "zod";
import { applyOrderActions, type ActionBatchResult, type OrderAction } from "@/lib/domain/order-actions";
import { buildVoiceContext, catalogKeyterms, planActions, type PlannedActions, type Withheld } from "@/lib/domain/voice-interpretation";
import { composeReply, type ReplyKind } from "@/lib/domain/voice-reply";
import { languageName, resolveReplyStyle, speechCode, type ReplyStyle } from "@/lib/domain/languages";
import { matchProduct } from "@/lib/domain/catalog-match";
import { canEditLines } from "@/lib/domain/order-state";
import { parseTranscript } from "@/lib/domain/voice-parser";
import type { CatalogProduct, OrderLine } from "@/lib/domain/types";
import { orderActionSchema, type voiceTurnSchema } from "@/lib/validation/schemas";
import { adminDb } from "../firebase-admin";
import { AppError, notFound, type ErrorCode } from "../errors";
import { loadMembership, type MemberContext } from "../auth";
import { getServerConfig } from "../config";
import { enforce } from "../rate-limit";
import { readRecording } from "../sarvam/audio";
import { sarvamConfig } from "../sarvam/client";
import { interpret } from "../sarvam/interpret";
import { streamSpeech } from "../sarvam/speak";
import { transcribe, type Transcript } from "../sarvam/transcribe";
import { istDate } from "../util";
import { bumpUsage, col, loadCatalog, toCatalogProduct, type DraftBinding, type OrderDoc } from "./common";
import { applyReceiptActions, type ReceiptDoc } from "./inventory";
import { applyActions } from "./orders";

type TurnInput = z.infer<typeof voiceTurnSchema>;
type Target = TurnInput["target"];

/** Longest a turn may hold its claim: speech 2×12 s + interpretation 2×12 s, plus the write. */
const TURN_TTL_MS = 60_000;
const SPEECH_WINDOW_MS = 10 * 60_000;
const MAX_SPEECH_REQUESTS = 3;
const MAX_ACTIVE_PER_STORE = 6;

export interface TurnOutcome {
  status: "applied" | "nothing" | "silence";
  result: ActionBatchResult | null;
  withheld: Withheld[];
  reply: { kind: ReplyKind; text: string; style: ReplyStyle | null };
  /** Who read the transcript: the model, or the rule-based parser when the model was unavailable. */
  interpretedBy: "model" | "rules" | null;
  revision: number;
}
export interface TurnResponse extends TurnOutcome {
  turnId: string;
  replayed: boolean;
  heard: { text: string; languageCode: string | null; language: string | null } | null;
}

interface TurnDoc {
  uid: string;
  storeId: string;
  /** Both absent when the turn was cancelled before its recording arrived. */
  target?: Target;
  targetId?: string;
  status: "ACTIVE" | "ENDED" | "REVOKED";
  createdAt: Timestamp;
  expiresAt: Timestamp;
  outcome?: TurnOutcome | null;
  failure?: { code: ErrorCode; message: string } | null;
  speechRequests?: number;
}

const turnRef = (turnId: string) => adminDb().collection("voiceSessions").doc(turnId);
const targetRef = (storeId: string, target: Target, id: string) => col(storeId, target === "order" ? "orders" : "stockReceipts").doc(id);

/** The draft must be the speaker's own, still editable, and exactly the version they were looking at. */
function readDraft(ctx: MemberContext, target: Target, data: unknown, expectedRevision: number): OrderLine[] {
  const doc = data as (OrderDoc & ReceiptDoc) | undefined;
  if (!doc || doc.createdBy !== ctx.uid) throw notFound(target === "order" ? "Order" : "Stock receipt");
  const editable = target === "order" ? canEditLines(doc, ctx.actor) : (doc.status as string) === "DRAFT";
  if (!editable) throw new AppError("INVALID_STATE", target === "order" ? "This order was already sent. Start a new one to use voice." : "This delivery is already confirmed.");
  if (doc.revision !== expectedRevision) throw changed(doc.revision);
  return target === "order" ? doc.items : doc.lines;
}
const changed = (revision: number) => new AppError("REVISION_CONFLICT", "The list changed while you were speaking, so nothing was added. Please say it again.", { revision });

export async function runVoiceTurn(ctx: MemberContext, input: TurnInput, audio: Uint8Array<ArrayBuffer>): Promise<TurnResponse> {
  const cfg = getServerConfig();
  sarvamConfig();
  if (input.target === "receipt" && ctx.role !== "OWNER") throw new AppError("FORBIDDEN", "Only the owner can receive stock");
  enforce(`voice:user:${ctx.uid}`, 15, 60_000, "That's a lot of voice turns. Wait a moment, or type the order.");
  enforce(`voice:store:${ctx.storeId}`, 60, 60_000, "Voice is busy in this store. Wait a moment, or type the order.");

  const recording = readRecording(audio, cfg.voice.maxRecordingSeconds);
  if (recording.silent) {
    // Nothing to recognize: answer without a claim, a write or a paid call.
    const style = resolveReplyStyle(input.reply, input.input, null, "") ?? "en";
    const reply = { ...composeReply(null, { style, mode: input.target, items: [], catalog: [] }), style: null };
    return { turnId: input.turnId, replayed: false, heard: null, status: "silence", result: null, withheld: [], reply, interpretedBy: null, revision: input.expectedRevision };
  }

  const claim = await claimTurn(ctx, input, recording.seconds);
  if (claim.replay) return claim.replay;

  const metrics: Record<string, unknown> = { seconds: Math.round(recording.seconds * 10) / 10 };
  let heard: Transcript | null = null;
  try {
    const catalog = (await loadCatalog(ctx.storeId)).map(toCatalogProduct);
    const t0 = Date.now();
    heard = await transcribe(recording, { language: speechCode(input.input), keyterms: catalogKeyterms(catalog, claim.items) });
    metrics.sttMs = Date.now() - t0;
    metrics.language = heard.languageCode;

    let plan: PlannedActions = { actions: [], withheld: [], askedTotal: false };
    let interpretedBy: TurnOutcome["interpretedBy"] = null;
    if (heard.text) {
      const items = await recheck(ctx, input); // don't pay for the second call if the turn is already void
      const clipped = input.stoppedBy !== "user" && (heard.trailingSilence === null || heard.trailingSilence < 0.6);
      const context = buildVoiceContext(input.target, items, catalog, heard.text);
      const t1 = Date.now();
      let providerError: AppError | null = null;
      const answer = await interpret(heard.text, context).catch((err) => {
        if (!(err instanceof AppError)) throw err;
        providerError = err;
        return null;
      });
      metrics.llmMs = Date.now() - t1;
      metrics.tokensIn = answer?.tokensIn;
      metrics.tokensOut = answer?.tokensOut;
      if (answer?.interpretation) {
        plan = planActions(answer.interpretation, context, catalog, heard.text, clipped);
        interpretedBy = "model";
      } else {
        const rules = clipped ? null : planWithRules(heard.text, catalog);
        if (!rules && providerError) throw providerError;
        if (rules) {
          plan = rules;
          interpretedBy = "rules";
        }
      }
    }

    const style = resolveReplyStyle(input.reply, input.input, heard.languageCode, heard.text, input.previousReply);
    const describe = (result: ActionBatchResult | null, items: OrderLine[]) => ({
      ...composeReply(result, { style: style ?? "en", mode: input.target, items, catalog, cutOff: plan.withheld.some((w) => w.reason === "cut_off"), askedTotal: plan.askedTotal }),
      style,
    });
    const actions = plan.actions.map((a) => orderActionSchema.parse(a)) as OrderAction[];
    let outcome: TurnOutcome;
    if (!actions.length) {
      // Questions about the total change nothing, so they never touch the draft.
      const items = await recheck(ctx, input);
      const summary = plan.askedTotal ? applyOrderActions({ items, history: [] }, [{ type: "get_summary" }], { catalog, actor: ctx.actor, actionId: input.turnId, reviewAllowed: false }).result : null;
      outcome = { status: summary ? "applied" : "nothing", result: summary, withheld: plan.withheld, reply: describe(summary, items), interpretedBy, revision: input.expectedRevision };
      await adminDb().runTransaction(async (tx) => {
        await assertActive(tx, ctx, input.turnId);
        finish(tx, input.turnId, { outcome });
      });
    } else {
      let committed: TurnOutcome | null = null;
      const binding: DraftBinding = {
        check: (tx) => assertActive(tx, ctx, input.turnId),
        commit: (tx, applied) => {
          committed = { status: "applied", result: applied.result, withheld: plan.withheld, reply: describe(applied.result, applied.items), interpretedBy, revision: applied.revision };
          finish(tx, input.turnId, { outcome: committed });
        },
      };
      const batch = { actionId: input.turnId, expectedRevision: input.expectedRevision, actions };
      const heardNote = { text: heard.text, source: "sarvam" };
      if (input.target === "order") await applyActions(ctx, input.targetId, batch, heardNote, binding);
      else await applyReceiptActions(ctx, input.targetId, batch, heardNote, binding);
      if (!committed) throw new AppError("INTERNAL", "Something went wrong. Please try again.");
      outcome = committed;
    }
    metrics.status = outcome.status;
    metrics.interpretedBy = interpretedBy;
    bumpUsage(null, ctx.storeId, { voiceCommands: 1, voiceTokensIn: Number(metrics.tokensIn) || 0, voiceTokensOut: Number(metrics.tokensOut) || 0, ...(outcome.status === "nothing" ? { voiceFailures: 1 } : {}) });
    return { turnId: input.turnId, replayed: false, heard: { text: heard.text, languageCode: heard.languageCode, language: languageName(heard.languageCode) }, ...outcome };
  } catch (err) {
    const failure = toFailure(err);
    metrics.status = failure.code;
    await failTurn(input.turnId, failure);
    bumpUsage(null, ctx.storeId, { voiceCommands: 1, voiceFailures: 1, voiceTokensIn: Number(metrics.tokensIn) || 0, voiceTokensOut: Number(metrics.tokensOut) || 0 });
    // Hand back what was heard so the worker can fix it as text instead of repeating the list.
    if (err instanceof AppError && heard?.text) throw new AppError(err.code, err.message, { ...err.details, heard: heard.text });
    throw err;
  } finally {
    // Operational numbers only: no transcript, product, order or person.
    console.log(JSON.stringify({ level: "info", msg: "voice turn", ...metrics }));
  }
}

/** Claim the turn id and reserve today's allowance before any paid call. */
async function claimTurn(ctx: MemberContext, input: TurnInput, seconds: number): Promise<{ replay: TurnResponse } | { replay: null; items: OrderLine[] }> {
  const { dailyTurnLimit, dailySecondsLimit } = getServerConfig().voice;
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ref = turnRef(input.turnId);
    const existing = (await tx.get(ref)).data() as TurnDoc | undefined;
    if (existing) return { replay: replayOf(ctx, input, existing) };

    const sessions = db.collection("voiceSessions").where("status", "==", "ACTIVE");
    const [draft, usage, mine, shop] = await Promise.all([
      tx.get(targetRef(ctx.storeId, input.target, input.targetId)),
      tx.get(col(ctx.storeId, "usage").doc(istDate())),
      tx.get(sessions.where("uid", "==", ctx.uid)),
      tx.get(sessions.where("storeId", "==", ctx.storeId)),
    ]);
    const items = readDraft(ctx, input.target, draft.data(), input.expectedRevision);
    const used = (name: string) => (usage.get(name) as number | undefined) ?? 0;
    if (used("voiceSessions") >= dailyTurnLimit || used("voiceSecondsEstimated") + seconds > dailySecondsLimit) {
      throw new AppError("RATE_LIMITED", "Today's voice limit for this store is reached. Typing and manual entry still work.");
    }
    const ts = Timestamp.now();
    const busy = shop.docs.filter((d) => d.get("uid") !== ctx.uid && (d.get("expiresAt") as Timestamp).toMillis() > ts.toMillis());
    if (busy.length >= MAX_ACTIVE_PER_STORE) throw new AppError("RATE_LIMITED", "Voice is busy in this store. Try again in a moment, or type the order.");
    // One turn per person: a newer recording replaces one that is still being worked on.
    for (const d of mine.docs) tx.update(d.ref, { status: "ENDED", endedAt: ts, endReason: "superseded", failure: { code: "VOICE_CANCELLED", message: "A newer recording replaced this one." } });
    tx.set(ref, {
      sessionId: ref.id,
      provider: "sarvam",
      uid: ctx.uid,
      storeId: ctx.storeId,
      role: ctx.role,
      target: input.target,
      targetId: input.targetId,
      mode: input.target === "order" ? "billing" : "inventory",
      status: "ACTIVE",
      baseRevision: input.expectedRevision,
      seconds: Math.ceil(seconds),
      speechRequests: 0,
      createdAt: ts,
      expiresAt: Timestamp.fromMillis(ts.toMillis() + TURN_TTL_MS),
      endedAt: null,
    });
    bumpUsage(tx, ctx.storeId, { voiceSessions: 1, voiceSecondsEstimated: Math.ceil(seconds) });
    return { replay: null, items };
  });
}

function replayOf(ctx: MemberContext, input: Pick<TurnInput, "turnId"> & Partial<TurnInput>, doc: TurnDoc): TurnResponse {
  if (doc.uid !== ctx.uid || doc.storeId !== ctx.storeId) throw notFound("Voice turn");
  if (input.targetId && doc.targetId && (doc.targetId !== input.targetId || doc.target !== input.target)) throw new AppError("IDEMPOTENCY_MISMATCH", "This recording belongs to another list");
  if (doc.outcome) return { turnId: input.turnId, replayed: true, heard: null, ...doc.outcome };
  if (doc.failure) throw new AppError(doc.failure.code, doc.failure.message);
  if (doc.status === "ACTIVE" && doc.expiresAt.toMillis() > Date.now()) throw new AppError("VOICE_IN_PROGRESS", "Still working on that recording");
  throw new AppError("VOICE_TIMEOUT", "That recording wasn't finished. Your order is unchanged. Please say it again.");
}

/** Reconcile after a lost connection: the stored outcome, or a coded error. Never calls Sarvam. */
export async function getVoiceTurn(ctx: MemberContext, turnId: string): Promise<TurnResponse> {
  const doc = (await turnRef(turnId).get()).data() as TurnDoc | undefined;
  if (!doc) throw notFound("Voice turn");
  return replayOf(ctx, { turnId }, doc);
}

/** The speaker changed their mind while the turn was running. A finished turn stays finished. */
export async function cancelVoiceTurn(ctx: MemberContext, turnId: string) {
  return adminDb().runTransaction(async (tx) => {
    const doc = (await tx.get(turnRef(turnId))).data() as TurnDoc | undefined;
    const failure: TurnDoc["failure"] = { code: "VOICE_CANCELLED", message: "Cancelled. Nothing was added." };
    if (!doc) {
      // Cancel overtook its own recording on a slow upload. Close the id now, so claimTurn refuses it on arrival.
      const ts = Timestamp.now();
      tx.set(turnRef(turnId), { sessionId: turnId, provider: "sarvam", uid: ctx.uid, storeId: ctx.storeId, role: ctx.role, status: "ENDED", createdAt: ts, expiresAt: Timestamp.fromMillis(ts.toMillis() + TURN_TTL_MS), endedAt: ts, endReason: failure.code, outcome: null, failure });
      return { cancelled: true };
    }
    if (doc.uid !== ctx.uid) throw notFound("Voice turn");
    if (doc.status !== "ACTIVE") return { cancelled: false };
    finish(tx, turnId, { failure });
    return { cancelled: true };
  });
}

/** Speech for a reply this server composed. Takes a turn id, never text, so it is not a speech proxy. */
export async function speakVoiceTurn(ctx: MemberContext, turnId: string): Promise<ReadableStream<Uint8Array>> {
  sarvamConfig();
  const reply = await adminDb().runTransaction(async (tx) => {
    const ref = turnRef(turnId);
    const doc = (await tx.get(ref)).data() as TurnDoc | undefined;
    if (!doc || doc.uid !== ctx.uid || doc.storeId !== ctx.storeId || !doc.outcome) throw notFound("Voice reply");
    if (!doc.outcome.reply.style) throw new AppError("VOICE_UNAVAILABLE", "There is no spoken reply in this language. It's on screen.");
    if (Date.now() - doc.createdAt.toMillis() > SPEECH_WINDOW_MS || (doc.speechRequests ?? 0) >= MAX_SPEECH_REQUESTS) throw new AppError("RATE_LIMITED", "That reply can't be played again. It's on screen.");
    tx.update(ref, { speechRequests: (doc.speechRequests ?? 0) + 1 });
    bumpUsage(tx, ctx.storeId, { voiceCharacters: doc.outcome.reply.text.length });
    return { text: doc.outcome.reply.text, style: doc.outcome.reply.style };
  });
  const started = Date.now();
  const audio = await streamSpeech(reply.text, reply.style);
  console.log(JSON.stringify({ level: "info", msg: "voice reply", firstAudioMs: Date.now() - started, characters: reply.text.length, language: reply.style }));
  const member = await loadMembership(ctx.uid);
  if (member?.status !== "ACTIVE" || member.storeId !== ctx.storeId) {
    void audio.cancel().catch(() => undefined);
    throw new AppError("FORBIDDEN", "Your access to this store has been removed");
  }
  return audio;
}

// ── helpers ─────────────────────────────────────────────────────────────────

/** Cheap look between the two paid calls: still wanted, still a member, draft untouched. */
async function recheck(ctx: MemberContext, input: TurnInput): Promise<OrderLine[]> {
  const [turn, member, draft] = await Promise.all([turnRef(input.turnId).get(), loadMembership(ctx.uid), targetRef(ctx.storeId, input.target, input.targetId).get()]);
  assertUsable(ctx, turn.data() as TurnDoc | undefined, member?.storeId === ctx.storeId ? member.status : undefined, member?.role);
  return readDraft(ctx, input.target, draft.data(), input.expectedRevision);
}

async function assertActive(tx: Transaction, ctx: MemberContext, turnId: string) {
  const memberRef: DocumentReference = adminDb().doc(`stores/${ctx.storeId}/members/${ctx.uid}`);
  const [turn, member] = await Promise.all([tx.get(turnRef(turnId)), tx.get(memberRef)]);
  assertUsable(ctx, turn.data() as TurnDoc | undefined, member.get("status"), member.get("role"));
}

function assertUsable(ctx: MemberContext, turn: TurnDoc | undefined, memberStatus: string | undefined, role: string | undefined) {
  if (memberStatus !== "ACTIVE" || role !== ctx.role || turn?.status === "REVOKED") throw new AppError("FORBIDDEN", "Your access to this store has been removed");
  if (turn?.status !== "ACTIVE") throw new AppError("VOICE_CANCELLED", "Cancelled. Nothing was added.");
}

function finish(tx: Transaction, turnId: string, end: { outcome?: TurnOutcome; failure?: TurnDoc["failure"] }) {
  tx.update(turnRef(turnId), { status: "ENDED", endedAt: Timestamp.now(), endReason: end.failure ? end.failure.code : "done", outcome: end.outcome ?? null, failure: end.failure ?? null });
}

async function failTurn(turnId: string, failure: NonNullable<TurnDoc["failure"]>) {
  await adminDb()
    .runTransaction(async (tx) => {
      const doc = (await tx.get(turnRef(turnId))).data() as TurnDoc | undefined;
      if (doc?.status === "ACTIVE") finish(tx, turnId, { failure });
    })
    .catch(() => undefined); // the claim expires on its own
}

function toFailure(err: unknown): NonNullable<TurnDoc["failure"]> {
  return err instanceof AppError ? { code: err.code, message: err.message } : { code: "INTERNAL", message: "Something went wrong. Please try again." };
}

/**
 * Recovery when the model is down or unreadable: the rule-based parser, only for Hindi/English text
 * and only when every item is a product this shop sells. Anything less certain is asked again.
 */
function planWithRules(text: string, catalog: CatalogProduct[]): PlannedActions | null {
  if (/[^\u0000-\u024f\u0900-\u097f\u2000-\u206f\u20a0-\u20cf]/.test(text)) return null;
  const { actions } = parseTranscript(text);
  const known = actions.every((a) => (a.type === "add_items" ? a.items.every((i) => matchProduct(i.product_query, catalog).kind !== "none") : true));
  if (!actions.length || !known) return null;
  return { actions: actions.filter((a) => a.type !== "get_summary"), withheld: [], askedTotal: actions.some((a) => a.type === "get_summary") };
}
