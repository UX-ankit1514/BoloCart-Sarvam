"use client";
import { Suspense, use, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Copy, MessageCircle, Mic, Printer, Share2, Undo2 } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { Banner, Button, Field, LinkButton, Sheet, Skeleton } from "@/components/ui";
import { ReceiptCard } from "@/components/billing/receipt";
import { buildReceiptMessage } from "@/lib/client/receipt-message";
import { api, errorMessage } from "@/lib/client/api";
import { useDocLive } from "@/lib/client/hooks";
import { newId } from "@/lib/client/ids";
import { formatQuantity } from "@/lib/domain/units";
import type { InvoiceView } from "@/lib/client/types";

function Receipt({ id }: { id: string }) {
  const session = useSession();
  const toast = useToast();
  const params = useSearchParams();
  const fresh = params.get("new") === "1";
  const { data: invoice, loading, error } = useDocLive<InvoiceView>(`stores/${session.storeId}/invoices/${id}`);
  const [waOpen, setWaOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [confirmPhone, setConfirmPhone] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [returned, setReturned] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const digits = phone.replace(/\D/g, "");
  const waNumber = digits.length === 10 ? `91${digits}` : digits.length === 12 && digits.startsWith("91") ? digits : null;

  function openWhatsApp(withNumber: boolean) {
    if (!invoice) return;
    // Click-to-chat only: WhatsApp opens with a prefilled message; nothing is sent automatically.
    const url = `https://wa.me/${withNumber && waNumber ? waNumber : ""}?text=${encodeURIComponent(buildReceiptMessage(invoice))}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setWaOpen(false);
    setConfirmPhone(false);
    setPhone("");
    toast.show("WhatsApp opened with the receipt. Tap send there to share it.", "info");
  }

  async function copy() {
    if (!invoice) return;
    try {
      await navigator.clipboard.writeText(buildReceiptMessage(invoice));
      toast.show("Receipt text copied", "success");
    } catch {
      toast.show("Copy isn't available here. Use Print instead.", "error");
    }
  }

  async function share() {
    if (!invoice) return;
    try {
      await navigator.share({ title: `Receipt ${invoice.receiptNumber}`, text: buildReceiptMessage(invoice) });
    } catch {
      /* cancelled or unsupported — receipt stays available */
    }
  }

  async function doVoid() {
    if (!invoice) return;
    setBusy(true);
    try {
      const byProduct = new Map<string, number>();
      for (const s of invoice.itemSnapshots) {
        const q = Number(returned[s.lineId] ?? 0);
        if (q > 0) {
          const base = s.baseUnit === "unit" ? Math.round(q) : Math.round(q * 1000);
          byProduct.set(s.productId, (byProduct.get(s.productId) ?? 0) + base);
        }
      }
      await api(`/api/bills/${id}/void`, {
        body: { reason: reason.trim(), idempotencyKey: newId(), returnedItems: [...byProduct].map(([productId, quantityBaseUnits]) => ({ productId, quantityBaseUnits })) },
      });
      toast.show("Bill voided. Only returned items were restocked.", "info");
      setVoidOpen(false);
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader back="/owner/bills" title={invoice ? invoice.receiptNumber : "Receipt"} eyebrow="Digital receipt" />
      <div className="flex flex-col gap-4 px-5">
        {loading && <Skeleton className="h-80 rounded-card" />}
        {(error || (!loading && !invoice)) && <Banner tone="error">{error ?? "Receipt not found."}</Banner>}
        {invoice && (
          <>
            {fresh && invoice.status === "ACTIVE" && (
              <Banner tone="success" icon={<CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />}>
                Bill saved and stock updated.
              </Banner>
            )}
            <ReceiptCard invoice={invoice} />
            <div className="grid grid-cols-2 gap-2 print:hidden">
              <Button variant="night" size="md" icon={<MessageCircle className="size-4" aria-hidden />} onClick={() => setWaOpen(true)}>
                WhatsApp
              </Button>
              <Button variant="outline" size="md" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
                Print / PDF
              </Button>
              <Button variant="outline" size="md" icon={<Copy className="size-4" aria-hidden />} onClick={() => void copy()}>
                Copy text
              </Button>
              {typeof navigator !== "undefined" && "share" in navigator ? (
                <Button variant="outline" size="md" icon={<Share2 className="size-4" aria-hidden />} onClick={() => void share()}>
                  Share
                </Button>
              ) : (
                <span />
              )}
            </div>
            <LinkButton href="/owner/orders/new" icon={<Mic className="size-5" aria-hidden />} block className="print:hidden">
              New order
            </LinkButton>
            {invoice.status === "ACTIVE" && (
              <Button variant="ghost" size="sm" className="text-coral-text print:hidden" icon={<Undo2 className="size-4" aria-hidden />} onClick={() => setVoidOpen(true)}>
                Void this bill
              </Button>
            )}
          </>
        )}
      </div>

      <Sheet
        open={waOpen}
        onClose={() => {
          setWaOpen(false);
          setConfirmPhone(false);
        }}
        title="Share on WhatsApp"
        footer={
          confirmPhone ? (
            <div className="flex gap-2">
              <Button variant="outline" block onClick={() => setConfirmPhone(false)}>
                Edit number
              </Button>
              <Button block onClick={() => openWhatsApp(true)}>
                Yes, open chat
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Button block disabled={!waNumber} onClick={() => setConfirmPhone(true)}>
                Continue
              </Button>
              <Button variant="outline" block onClick={() => openWhatsApp(false)}>
                Choose contact in WhatsApp
              </Button>
            </div>
          )
        }
      >
        {confirmPhone ? (
          <p className="text-body text-ink">
            Open a WhatsApp chat with <b className="tnum">+{waNumber}</b>? Check the number with the customer first.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <Field label="Customer mobile (optional)" type="tel" inputMode="tel" autoComplete="off" placeholder="10-digit number" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={15} />
            <p className="text-caption text-muted">Ask the customer first. The number is used only to open the chat — BoloCart does not store it.</p>
          </div>
        )}
      </Sheet>

      <Sheet
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        title="Void bill"
        footer={
          <Button variant="danger" block loading={busy} disabled={reason.trim().length < 3} onClick={() => void doVoid()}>
            Void bill
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-body-sm text-ink-soft">The original receipt is kept and marked voided. Stock is restored only for goods actually returned to the shelf.</p>
          <Field label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Customer returned items" />
          {invoice?.itemSnapshots.map((s) => (
            <Field
              key={s.lineId}
              label={`${s.name}${s.variant ? ` ${s.variant}` : ""} returned (${s.baseUnit === "unit" ? "units" : s.baseUnit === "g" ? "kg" : "L"}, sold ${formatQuantity(s.quantityBaseUnits, s.baseUnit, s.sellUnit)})`}
              inputMode="decimal"
              placeholder="0"
              value={returned[s.lineId] ?? ""}
              onChange={(e) => setReturned((r) => ({ ...r, [s.lineId]: e.target.value.replace(/[^0-9.]/g, "") }))}
            />
          ))}
        </div>
      </Sheet>
    </>
  );
}

export default function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <Receipt id={id} />
    </Suspense>
  );
}
