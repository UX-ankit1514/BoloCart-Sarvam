"use client";
// Practice order for the no-key demo: the real cart rows, question, change strip and Undo on a cart that
// lives in this component only. It has no send button and never uses the mic, the API or this phone's drafts.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { OrderAction } from "@/lib/domain/order-actions";
import { canCorrect, EMPTY_PRACTICE, PRACTICE_CORRECTION, PRACTICE_ORDER, practiceStep, practiceTurn, type PracticeState, type PracticeStep } from "@/lib/domain/practice-order";
import { estimateDraftTotal } from "@/lib/domain/pricing";
import { useToast } from "@/components/providers";
import { PageHeader } from "@/components/shell";
import { Banner, Button, Money } from "@/components/ui";
import { ChangeStrip, DockPanel } from "@/components/voice/voice-controls";
import { revealChange, rowNotes } from "@/components/voice/feedback";
import { LineList, LineRow } from "./line-row";

function guide(step: PracticeStep, result: PracticeState["result"]): string {
  if (step === "choose") return "More than one pack matches, so BoloCart asks instead of guessing. Pick either one.";
  if (step === "correct") return `The customer now wants just one Maggi. Tap “${PRACTICE_CORRECTION}” to say so.`;
  if (step === "done") return "That's back as it was. Restart to try the other pack, or exit to place a normal order.";
  return result?.changes.some((c) => c.kind === "updated") ? "The same line changed, and the total with it. Tap Undo to reverse it." : "Tap Undo to reverse that.";
}

export function PracticeOrder({ exitTo }: { exitTo: string }) {
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState(EMPTY_PRACTICE);
  const startRef = useRef<HTMLButtonElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const { draft, result, heard } = state;
  const step = practiceStep(state);

  function say(input: string | OrderAction[]) {
    const next = practiceTurn(state, input);
    setState(next);
    if (next.problem) toast.show(next.problem, "error");
  }

  // Bring the open question into view, and keep the keyboard close by when the tapped button is gone.
  const shown = useRef(state);
  useEffect(() => {
    if (shown.current === state) return;
    shown.current = state;
    if (state === EMPTY_PRACTICE) startRef.current?.focus();
    else if (document.activeElement === document.body) (guideRef.current ?? startRef.current)?.focus({ preventScroll: true });
    if (state.result) revealChange(state.result);
  }, [state]);

  const notes = rowNotes(result);
  const questions = draft.items.filter((l) => l.unresolved).length;

  return (
    <>
      <PageHeader sky eyebrow="Synthetic data" title="Practice order" />
      <section aria-label="Practice" className="sticky top-[calc(8px+env(safe-area-inset-top,0px))] z-30 mx-5 mb-4 flex items-center gap-1 rounded-md bg-sun-soft py-1.5 pl-4 pr-1.5 text-sun-text shadow-sm">
        <p className="min-w-0 flex-1 text-caption">
          <b className="block text-body-sm font-semibold">Practice</b>
          Nothing saved or sent
        </p>
        <Button variant="ghost" size="sm" className="px-3" onClick={() => setState(EMPTY_PRACTICE)}>Restart</Button>
        <Button variant="outline" size="sm" onClick={() => router.replace(exitTo)}>Exit</Button>
      </section>

      <div className="flex flex-1 flex-col gap-4 px-5">
        {step === "order" ? (
          <section aria-labelledby="practice-start" className="flex flex-col items-center gap-4 rounded-card border border-hairline bg-surface px-5 py-6 text-center shadow-sm">
            <div>
              <h2 id="practice-start" className="text-title-3 font-semibold">A customer is at the counter</h2>
              <p className="mt-1 text-body-sm text-muted">Tap what the helper says. This uses no microphone, API key or credits.</p>
            </div>
            <Button ref={startRef} block className="py-3" onClick={() => say(PRACTICE_ORDER)}>“{PRACTICE_ORDER}”</Button>
            <p className="text-body-sm text-ink-soft">Half a kilo of loose rice and two packets of Maggi</p>
          </section>
        ) : (
          <>
            <div ref={guideRef} tabIndex={-1} className="rounded-md">
              <Banner>{guide(step, result)}</Banner>
            </div>
            <LineList label="Practice items">
              {draft.items.map((line) => (
                <LineRow key={line.lineId} line={line} mode="practice" role="HELPER" changed={notes.get(line.lineId)} onAction={say} />
              ))}
            </LineList>
            <div className="dock-spacer" />
            <DockPanel>
              <div className="flex flex-col gap-3">
                {result && <ChangeStrip feedback={{ result, heard: heard ?? undefined }} onUndo={result.undone ? undefined : () => say([{ type: "undo" }])} />}
                <div className="flex min-h-14 flex-wrap items-center gap-2">
                  <div className="min-w-min flex-[999]">
                    <p className="sr-only">Practice total</p>
                    <Money paise={estimateDraftTotal(draft.items)} className="block text-title-2 font-bold" />
                    <p className={questions ? "text-caption font-semibold text-sun-text" : "text-caption text-muted"}>
                      {questions ? `${questions} ${questions > 1 ? "questions" : "question"}` : `${draft.items.length} ${draft.items.length === 1 ? "item" : "items"}`}
                    </p>
                  </div>
                  {canCorrect(draft) && <Button className="min-h-14 flex-[1_0_auto] px-4" onClick={() => say(PRACTICE_CORRECTION)}>“{PRACTICE_CORRECTION}”</Button>}
                </div>
              </div>
            </DockPanel>
          </>
        )}
      </div>
    </>
  );
}
