"use client";
import { useCallback, useRef, useState } from "react";
import { Check, PackagePlus, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { Banner, Button, Card, EmptyState } from "@/components/ui";
import { VoicePanel } from "@/components/voice/voice-panel";
import { ProductPicker } from "@/components/billing/product-picker";
import { api, errorMessage } from "@/lib/client/api";
import { useCatalog } from "@/lib/client/catalog";
import { useDocLive } from "@/lib/client/hooks";
import { newId } from "@/lib/client/ids";
import { formatQuantity } from "@/lib/domain/units";
import type { ActionBatchResult, OrderAction } from "@/lib/domain/order-actions";
import type { ReceiptView } from "@/lib/client/types";

export default function ReceiveStock() {
  const session = useSession();
  const toast = useToast();
  const { products: catalog } = useCatalog(session.localPrefix);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const idRef = useRef<string | null>(null);
  const { data: receipt, error } = useDocLive<ReceiptView>(receiptId ? `stores/${session.storeId}/stockReceipts/${receiptId}` : null);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const ensure = useCallback(async () => {
    if (idRef.current) return idRef.current;
    const id = newId();
    await api("/api/inventory/receipts", { body: { receiptId: id } });
    idRef.current = id;
    setReceiptId(id);
    return id;
  }, []);

  async function act(actions: OrderAction[]) {
    setBusy(true);
    try {
      const id = await ensure();
      const res = await api<{ result: ActionBatchResult | null }>(`/api/inventory/receipts/${id}`, { method: "PATCH", body: { actionId: newId(), actions } });
      if (res.result?.errors.length && !res.result.applied_items) toast.show(res.result.errors[0].message, "error");
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!receipt || !receiptId) return;
    setBusy(true);
    try {
      await api("/api/inventory/receive", { body: { receiptId, expectedRevision: receipt.revision } });
      toast.show("Stock received and inventory updated", "success");
      idRef.current = null;
      setReceiptId(null);
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const lines = receipt?.lines ?? [];
  const unresolved = lines.some((l) => l.unresolved);

  return (
    <>
      <PageHeader back="/owner/inventory" title="Receive stock" eyebrow="Supplier delivery" />
      <div className="flex flex-col gap-4 px-5">
        <Card className="pt-6">
          <VoicePanel
            target="receipt"
            ensureTarget={ensure}
            onTranscript={async (text, source) => {
              const id = await ensure();
              const res = await api<{ result: ActionBatchResult | null; message?: string }>("/api/voice/transcript", {
                body: { target: "receipt", targetId: id, transcript: text, actionId: newId(), source },
              });
              if (!res.result) toast.show(res.message ?? "No items found", "info");
              return { unresolved: Boolean(res.result?.unresolved_items.length) };
            }}
            lastHeard={receipt?.lastHeard?.text ?? null}
            examples={["Aaj 50 kilo cheeni, 20 kilo aata aur 30 packet Kurkure aaye hain", "24 bottle Diet Coke"]}
          />
        </Card>
        {error && <Banner tone="error">{error}</Banner>}
        <div className="flex items-center justify-between">
          <h2 className="text-title-3 font-semibold">Received items</h2>
          <Button variant="soft" size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setPickerOpen(true)}>Add item</Button>
        </div>
        {lines.length === 0 ? (
          <EmptyState icon={<PackagePlus className="size-6" />} title="Nothing yet" body="Speak or add what the supplier delivered. Stock changes only after you confirm." />
        ) : (
          <ul className="flex flex-col gap-3">
            {lines.map((l) => (
              <li key={l.lineId} className="rounded-[20px] border border-hairline bg-surface p-4 shadow-xs">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-headline font-semibold">{l.productName ? `${l.productName}${l.variant ? ` · ${l.variant}` : ""}` : l.query}</p>
                    <p className="text-body-sm text-muted">{l.productId && !l.unresolved ? `+${formatQuantity(l.quantityBaseUnits, l.baseUnit, l.sellUnit)}` : "Needs a product match"}</p>
                  </div>
                  <button aria-label="Remove" disabled={busy} onClick={() => void act([{ type: "remove_item", lineId: l.lineId }])} className="flex size-11 items-center justify-center rounded-[14px] border border-hairline">
                    <Trash2 className="size-4 text-coral-text" />
                  </button>
                </div>
                {l.unresolved && l.unresolved.candidates.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {l.unresolved.candidates.map((c) => (
                      <button key={c.productId} disabled={busy} onClick={() => void act([{ type: "resolve_clarification", lineId: l.lineId, productId: c.productId }])} className="min-h-10 rounded-full border border-sky-500/40 px-3 text-body-sm font-semibold text-sky-800">
                        {c.label.split(" · ")[0]}
                      </button>
                    ))}
                  </div>
                )}
                {l.unresolved && !l.unresolved.candidates.length && <p className="mt-1 text-caption text-sun-text">Unknown product — add it in Inventory first, or remove this line.</p>}
              </li>
            ))}
          </ul>
        )}
        <Button block loading={busy} disabled={!lines.length || unresolved} icon={<Check className="size-5" aria-hidden />} onClick={() => void confirm()}>
          Confirm stock receipt
        </Button>
        {unresolved && <p className="text-center text-caption text-sun-text">Resolve or remove unmatched items to confirm.</p>}
      </div>
      <ProductPicker open={pickerOpen} onClose={() => setPickerOpen(false)} catalog={catalog} showPrices={false} onAdd={(productId, quantity, unit) => void act([{ type: "add_product", productId, quantity, unit }])} />
    </>
  );
}
