// Typed commands and the free demo voice: text → rule-based parser (no AI) → the same action engine.
// Recorded speech goes through voice-turns.ts instead. Neither can submit, approve or finalize.
import { parseTranscript } from "@/lib/domain/voice-parser";
import type { OrderAction } from "@/lib/domain/order-actions";
import { orderActionSchema } from "@/lib/validation/schemas";
import { AppError } from "../errors";
import type { MemberContext } from "../auth";
import { bumpUsage } from "./common";
import { applyActions } from "./orders";
import { applyReceiptActions } from "./inventory";

export async function processTranscript(
  ctx: MemberContext,
  input: { target: "order" | "receipt"; targetId: string; transcript: string; actionId: string; source: string },
) {
  if (input.target === "receipt" && ctx.role !== "OWNER") throw new AppError("FORBIDDEN", "Only the owner can receive stock");
  const parsed = parseTranscript(input.transcript);
  const heard = { text: input.transcript, source: input.source };
  if (!parsed.actions.length) {
    bumpUsage(null, ctx.storeId, { voiceCommands: 1, voiceFailures: 1 });
    return { parsed, result: null, message: "I couldn't find any items in that. Try again or add items manually." };
  }
  const actions = parsed.actions.map((a) => orderActionSchema.parse(a)) as OrderAction[];
  const batch = { actionId: input.actionId, actions };
  const out = input.target === "order" ? await applyActions(ctx, input.targetId, batch, heard) : await applyReceiptActions(ctx, input.targetId, batch, heard);
  bumpUsage(null, ctx.storeId, { voiceCommands: 1, ...(out.result && out.result.status === "error" ? { voiceFailures: 1 } : {}) });
  return { parsed, result: out.result, replayed: out.replayed, revision: out.revision };
}
