"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { collection, query } from "firebase/firestore";
import { ArrowRight, Keyboard, PackagePlus, Plus } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { Banner, Button, Tag } from "@/components/ui";
import { LineList, LineRow } from "@/components/billing/line-row";
import { ProductPicker } from "@/components/billing/product-picker";
import { feedbackFromTurn, revealChange, rowNotes, type Feedback } from "@/components/voice/feedback";
import { useVoice } from "@/components/voice/use-voice";
import { ChangeStrip, LanguageChip, TypeSheet, VoiceDock, VoiceHero } from "@/components/voice/voice-controls";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { useCatalog } from "@/lib/client/catalog";
import { clientDb } from "@/lib/client/firebase";
import { useDocLive, useQueryLive } from "@/lib/client/hooks";
import { newId } from "@/lib/client/ids";
import { formatQuantity } from "@/lib/domain/units";
import type { ActionBatchResult, OrderAction } from "@/lib/domain/order-actions";
import type { ProductView, ReceiptView } from "@/lib/client/types";

const EXAMPLES = ["50 kilo cheeni, 20 kilo aata aur 30 packet Kurkure aaye hain", "24 bottle Diet Coke"];

/** Supplier delivery: same mic, same corrections, but it adds stock and only after the owner confirms. */
export default function ReceiveStock() {
  const session = useSession();
  const toast = useToast();
  const { products: catalog } = useCatalog(session.localPrefix);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const idRef = useRef<string | null>(null);
  const known = useRef(0);
  const { data: receipt, error } = useDocLive<ReceiptView>(receiptId ? `stores/${session.storeId}/stockReceipts/${receiptId}` : null);
  const shelf = useQueryLive<ProductView>(`stock:${session.storeId}`, () => query(collection(clientDb(), `stores/${session.storeId}/products`)));
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [findFor, setFindFor] = useState<string | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<(Feedback & { revision: number }) | null>(null);
  useEffect(() => {
    if (receipt) known.current = Math.max(known.current, receipt.revision);
  }, [receipt]);
  useEffect(() => {
    if (feedback) revealChange(feedback.result);
  }, [feedback]);

  const ensure = useCallback(async () => {
    if (idRef.current) return idRef.current;
    const id = newId();
    idRef.current = id; // one draft even when two actions race
    try {
      known.current = (await api<{ revision: number }>("/api/inventory/receipts", { body: { receiptId: id } })).revision;
    } catch (e) {
      idRef.current = null;
      throw e;
    }
    setReceiptId(id);
    return id;
  }, []);

  function report(result: ActionBatchResult | null, revision: number) {
    known.current = Math.max(known.current, revision);
    if (!result) return;
    if (result.changes.length || result.undone) setFeedback({ result, revision });
    if (result.errors.length && !result.applied_items) toast.show(result.errors[0].message, "error");
  }

  async function act(actions: OrderAction[], expectedRevision?: number) {
    setBusy(true);
    try {
      const id = await ensure();
      const res = await api<{ result: ActionBatchResult | null; revision: number }>(`/api/inventory/receipts/${id}`, { method: "PATCH", body: { actionId: newId(), actions, ...(expectedRevision ? { expectedRevision } : {}) } });
      report(res.result, res.revision);
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function transcript(text: string, source: "typed" | "browser-speech") {
    try {
      const id = await ensure();
      const res = await api<{ result: ActionBatchResult | null; revision?: number; message?: string }>("/api/voice/transcript", { body: { target: "receipt", targetId: id, transcript: text, actionId: newId(), source } });
      if (!res.result) throw new ApiError("VALIDATION_FAILED", res.message ?? "No items found in that", 422);
      report(res.result, res.revision ?? 0);
    } catch (e) {
      toast.show(errorMessage(e), "error");
      throw e;
    }
  }

  const voice = useVoice({
    kind: "receipt",
    prepare: async () => ({ id: await ensure(), revision: known.current }),
    onResult: (turn) => {
      known.current = Math.max(known.current, turn.revision);
      if (turn.result) setFeedback({ ...feedbackFromTurn(turn, turn.result), revision: turn.revision });
    },
    onTranscript: (text) => transcript(text, "browser-speech"),
  });

  async function confirm() {
    if (!receipt || !receiptId) return;
    setBusy(true);
    try {
      await api("/api/inventory/receive", { body: { receiptId, expectedRevision: receipt.revision } });
      toast.show("Stock added to inventory", "success");
      idRef.current = null;
      known.current = 0;
      setReceiptId(null);
      setFeedback(null);
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const lines = receipt?.lines ?? [];
  const open = lines.filter((l) => l.unresolved).length;
  const notes = rowNotes(feedback?.result);

  return (
    <>
      <PageHeader back="/owner/inventory" title="Receive stock" eyebrow="Supplier delivery" />
      <div className="flex flex-1 flex-col gap-4 px-5">
        <div className="flex">
          <Tag tone="success" icon={<PackagePlus className="size-3.5" aria-hidden />}>Adds to stock after you confirm. Not a sale.</Tag>
        </div>
        {error && <Banner tone="error">{error}</Banner>}
        {lines.length === 0 ? (
          <VoiceHero voice={voice} noun="delivery" example="50 किलो चीनी, 20 किलो आटा और 30 packet Kurkure" onType={(t) => setTyping(t ?? "")} onPick={() => setPickerOpen(true)} />
        ) : (
          <>
            <section aria-labelledby="received" className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <h2 id="received" className="text-headline font-semibold">Received</h2>
                <div className="flex">
                  <Button variant="ghost" size="sm" className="whitespace-nowrap px-2.5" icon={<Keyboard className="size-4" aria-hidden />} onClick={() => setTyping("")}>Type</Button>
                  <Button variant="ghost" size="sm" className="whitespace-nowrap px-2.5" icon={<Plus className="size-4" aria-hidden />} onClick={() => setPickerOpen(true)}>Add item</Button>
                </div>
              </div>
              <LineList label="Received items">
                {lines.map((l) => (
                  <LineRow key={l.lineId} line={l} mode="stock" role="OWNER" busy={busy} changed={notes.get(l.lineId)} onAction={(a) => {
                    voice.hush();
                    void act(a);
                  }} onFind={() => setFindFor(l.lineId)} />
                ))}
              </LineList>
              <div className="flex">
                <LanguageChip voice={voice} />
              </div>
            </section>

            <section aria-labelledby="after" className="rounded-card border border-hairline bg-surface px-4 py-3 shadow-sm">
              <h2 id="after" className="text-body-sm font-semibold text-ink-soft">Shelf after you confirm</h2>
              <ul className="mt-1 flex flex-col">
                {lines.filter((l) => l.productId && !l.unresolved).map((l) => {
                  const now = shelf.data.find((p) => p.productId === l.productId)?.availableStockBaseUnits;
                  return (
                    <li key={l.lineId} className="flex items-baseline justify-between gap-3 py-1 text-body-sm">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{l.productName}{l.variant ? ` ${l.variant}` : ""}</span>
                      {now !== undefined && (
                        <span className="tnum inline-flex shrink-0 items-center gap-1.5 text-muted">
                          {formatQuantity(now, l.baseUnit, l.sellUnit)}
                          <ArrowRight className="size-3.5" aria-label="to" />
                          <b className="text-meadow-text">{formatQuantity(now + l.quantityBaseUnits, l.baseUnit, l.sellUnit)}</b>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            <div className="dock-spacer" />
            <VoiceDock
              voice={voice}
              onType={(t) => setTyping(t ?? "")}
              above={feedback && <ChangeStrip feedback={feedback} voice={voice} showTotal={false} busy={busy} onUndo={feedback.result.undone || !feedback.result.changes.length ? undefined : () => void act([{ type: "undo" }], feedback.revision)} />}
            >
              <p className={open ? "min-w-min flex-[999] text-body-sm font-semibold text-sun-text" : "min-w-min flex-[999] text-body-sm font-semibold"} aria-live="polite">
                {open ? `${open} ${open === 1 ? "question" : "questions"}` : `${lines.length} ${lines.length === 1 ? "item" : "items"}`}
              </p>
              <Button variant="stock" className="min-h-14 flex-[1_0_auto] px-4" loading={busy} disabled={open > 0} icon={<PackagePlus className="size-5" aria-hidden />} onClick={() => void confirm()}>
                Confirm stock
              </Button>
            </VoiceDock>
          </>
        )}
      </div>
      <TypeSheet open={typing !== null} initial={typing ?? ""} examples={EXAMPLES} onClose={() => setTyping(null)} onSubmit={async (text) => {
        voice.clearProblem();
        await transcript(text, "typed");
      }} />
      <ProductPicker open={pickerOpen} onClose={() => setPickerOpen(false)} catalog={catalog} showPrices={false} onAdd={(productId, quantity, unit) => void act([{ type: "add_product", productId, quantity, unit }])} />
      <ProductPicker open={findFor !== null} onClose={() => setFindFor(null)} catalog={catalog} showPrices={false} onPick={(productId) => void act([{ type: "resolve_clarification", lineId: findFor!, productId }])} />
    </>
  );
}
