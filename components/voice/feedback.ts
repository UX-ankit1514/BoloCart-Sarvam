"use client";
// Turns a validated result into the few words the screen needs. Never reads model output.
import { LANGUAGE_INFO } from "@/lib/domain/languages";
import type { ActionBatchResult, LineChange } from "@/lib/domain/order-actions";
import { formatQuantity } from "@/lib/domain/units";
import type { TurnResponse } from "@/lib/server/services/voice-turns";

export interface Feedback {
  result: ActionBatchResult;
  /** Reply in the speaker's language; absent for taps and typed commands. */
  reply?: { text: string; lang?: string };
  heard?: string;
  note?: string;
}

const qty = (c: LineChange, base: number | null) => (base ? formatQuantity(base, c.baseUnit, c.sellUnit) : null);

export function describeChange(c: LineChange): string {
  const name = [c.name, c.variant].filter(Boolean).join(" ");
  const to = qty(c, c.toBaseUnits);
  const from = qty(c, c.fromBaseUnits);
  if (c.kind === "removed") return `Removed ${name}`;
  if (c.kind === "price") return `${name}: price proposed`;
  if (c.kind === "updated" && from && to && from !== to) return `${name}: ${from} → ${to}`;
  return to ? `${name}: ${to}` : `${name} needs an answer`;
}

/** Tag shown on each line touched by the last change. */
export function rowNotes(result: ActionBatchResult | null | undefined): Map<string, string> {
  const notes = new Map<string, string>();
  for (const c of result?.changes ?? []) {
    if (c.kind === "removed") continue;
    const moved = c.kind === "updated" && c.fromBaseUnits && c.toBaseUnits && c.fromBaseUnits !== c.toBaseUnits;
    notes.set(c.lineId, moved ? (c.baseUnit === "unit" ? `${c.fromBaseUnits} → ${c.toBaseUnits}` : `${qty(c, c.fromBaseUnits)} → ${qty(c, c.toBaseUnits)}`) : c.kind === "price" ? "Price" : c.kind === "updated" ? "Changed" : "New");
  }
  return notes;
}

export function feedbackFromTurn(turn: TurnResponse, result: ActionBatchResult): Feedback {
  const missed = turn.withheld.filter((w) => w.reason === "not_heard").map((w) => w.text).filter(Boolean);
  const cut = turn.withheld.find((w) => w.reason === "cut_off")?.text;
  return {
    result,
    reply: { text: turn.reply.text, lang: turn.reply.style ? LANGUAGE_INFO[turn.reply.style].code : undefined },
    heard: turn.heard?.text,
    note: missed.length
      ? `Not added, please check: ${missed.join(", ")}`
      : cut
        ? `Not added: “${cut}”`
        : !turn.reply.style && turn.heard?.language
          ? `No spoken reply in ${turn.heard.language}. Choose a reply language to hear one.`
          : turn.interpretedBy === "rules"
            ? "Read with basic rules because the AI was unavailable. Please check."
            : undefined,
  };
}

/** Scroll to the first open question, else the first change, without moving focus. */
export function revealChange(result: ActionBatchResult) {
  const id = result.unresolved_items[0]?.lineId ?? result.changes.find((c) => c.kind !== "removed")?.lineId;
  if (!id) return;
  // The live listener renders the new line a moment after the response.
  let tries = 0;
  const look = () => {
    const row = document.getElementById(`line-${id}`);
    if (row) row.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    else if (tries++ < 10) setTimeout(look, 60);
  };
  look();
}
