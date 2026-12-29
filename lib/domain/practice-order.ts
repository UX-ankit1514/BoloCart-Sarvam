// The practice order of the no-key demo. The same parser and cart engine as a real order, run on the
// synthetic demo catalog and kept in memory only: no order, stock, bill, storage or network is involved.
import { DEMO_CATALOG } from "./demo-catalog";
import { applyOrderActions, type ActionBatchResult, type OrderAction } from "./order-actions";
import type { DraftState } from "./types";
import { parseTranscript } from "./voice-parser";

/** Said as a helper would. The row itself shows that this rice is sold loose. */
export const PRACTICE_ORDER = "aadha kilo chawal aur do packet Maggi";
export const PRACTICE_CORRECTION = "Maggi ek kar do";

export interface PracticeState {
  draft: DraftState;
  turn: number;
  /** The last turn that changed something, as on a real order. */
  result: ActionBatchResult | null;
  /** The sentence behind that turn; null after a tap. */
  heard: string | null;
  /** Why the last turn changed nothing. */
  problem: string | null;
}

export const EMPTY_PRACTICE: PracticeState = { draft: { items: [], history: [] }, turn: 0, result: null, heard: null, problem: null };

/** One tap or one sentence. Every quantity and total comes from the engine. */
export function practiceTurn(state: PracticeState, input: string | OrderAction[]): PracticeState {
  const turn = state.turn + 1;
  const { state: draft, result } = applyOrderActions(state.draft, typeof input === "string" ? parseTranscript(input).actions : input, {
    catalog: DEMO_CATALOG,
    actor: { uid: "practice", role: "HELPER", displayName: "Practice" },
    actionId: `practice-${turn}`,
    reviewAllowed: false,
  });
  if (!result.changes.length && !result.undone) return { ...state, turn, problem: result.errors[0]?.message ?? "Nothing changed" };
  return { draft, turn, result, heard: typeof input === "string" ? input : null, problem: null };
}

export type PracticeStep = "order" | "choose" | "correct" | "undo" | "done";

/** What to suggest next, read from the cart so it stays right when someone goes their own way. */
export function practiceStep({ draft, result }: PracticeState): PracticeStep {
  if (!draft.items.length) return "order";
  if (draft.items.some((l) => l.unresolved)) return "choose";
  if (result?.undone) return "done";
  return canCorrect(draft) ? "correct" : "undo";
}

/** The correction only makes sense while there is more than one packet to take back. */
export const canCorrect = (draft: DraftState) =>
  draft.items.every((l) => !l.unresolved) && draft.items.some((l) => l.baseUnit === "unit" && l.quantityBaseUnits > 1);
