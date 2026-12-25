"use client";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CircleSlash, Plus, ReceiptText, RotateCcw } from "lucide-react";
import type { OrderAction } from "@/lib/domain/order-actions";
import type { PaymentMethod, PaymentStatus } from "@/lib/domain/types";
import { PageHeader } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { Banner, Button, Card, Field, LinkButton, Money, Segmented, Sheet, Skeleton, StatusTag } from "@/components/ui";
import { LineList, LineRow } from "@/components/billing/line-row";
import { ProductPicker } from "@/components/billing/product-picker";
import { DockPanel } from "@/components/voice/voice-controls";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { useCatalog } from "@/lib/client/catalog";
import { useDocLive } from "@/lib/client/hooks";
import { newId } from "@/lib/client/ids";
import { formatDateTime, orderNo, timeAgo } from "@/lib/client/format";
import type { OrderView } from "@/lib/client/types";
import type { Quote } from "@/lib/server/services/orders";

export default function BillReview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const session = useSession();
  const toast = useToast();
  const router = useRouter();
  const { data: order, loading, error } = useDocLive<OrderView>(`stores/${session.storeId}/orders/${id}`);
  const { products: catalog } = useCatalog(session.localPrefix);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [discount, setDiscount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [payStatus, setPayStatus] = useState<PaymentStatus>("RECEIVED");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [findFor, setFindFor] = useState<string | null>(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [note, setNote] = useState("");

  const loadQuote = useCallback(async () => {
    try {
      setQuote(await api<Quote>(`/api/orders/${id}/review`));
      setQuoteError(null);
    } catch (e) {
      setQuoteError(errorMessage(e));
    }
  }, [id]);

  // Refresh the server quote whenever the order changes (helper or owner edits).
  const revision = order?.revision;
  useEffect(() => {
    if (revision === undefined) return;
    let cancelled = false;
    api<Quote>(`/api/orders/${id}/review`)
      .then((q) => {
        if (!cancelled) {
          setQuote(q);
          setQuoteError(null);
        }
      })
      .catch((e) => !cancelled && setQuoteError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [revision, id]);

  async function act(actions: OrderAction[]) {
    if (!order) return;
    setBusy(true);
    try {
      const res = await api<{ result: { errors: { message: string }[]; applied_items: number } | null }>(`/api/orders/${id}`, {
        method: "PATCH",
        body: { actionId: newId(), expectedRevision: order.revision, actions },
      });
      if (res.result?.errors.length && !res.result.applied_items) toast.show(res.result.errors[0].message, "error");
    } catch (e) {
      toast.show(e instanceof ApiError && e.code === "REVISION_CONFLICT" ? "The order just changed. Showing the latest version." : errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const discountPaise = Math.round((Number(discount) || 0) * 100);
  const finalTotal = quote ? quote.totalPaise - discountPaise : 0;

  async function finalize() {
    if (!order || !quote) return;
    setBusy(true);
    // Same key for every retry of this bill → one invoice, one stock deduction.
    const keyName = `bolocart:finalize:${id}`;
    const idempotencyKey = sessionStorage.getItem(keyName) ?? newId();
    sessionStorage.setItem(keyName, idempotencyKey);
    try {
      await api(`/api/orders/${id}/finalize`, {
        body: { idempotencyKey, expectedRevision: quote.revision, priceVersions: quote.priceVersions, discountPaise, paymentMethod: method, paymentStatus: payStatus },
      });
      sessionStorage.removeItem(keyName);
      router.replace(`/owner/bills/${id}?new=1`);
    } catch (e) {
      if (e instanceof ApiError && ["STALE_PRICE", "REVISION_CONFLICT", "INSUFFICIENT_STOCK", "UNRESOLVED_ITEMS", "OVERRIDE_PENDING", "UNUSUAL_QUANTITY"].includes(e.code)) {
        sessionStorage.removeItem(keyName);
        await loadQuote();
      }
      toast.show(errorMessage(e), "error");
      setBusy(false);
    }
  }

  async function sendBack() {
    if (!order) return;
    setBusy(true);
    try {
      await api(`/api/orders/${id}/return`, { body: { expectedRevision: order.revision, note: note.trim() } });
      setReturnOpen(false);
      toast.show("Returned to helper for correction", "info");
      router.replace("/owner");
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      await api(`/api/orders/${id}/cancel`, { body: { reason: "Cancelled by owner" } });
      setCancelOpen(false);
      toast.show("Order cancelled. Inventory unchanged.", "info");
      router.replace("/owner");
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const reviewing = order?.status === "PENDING_REVIEW";
  const extrasFor = (lineId: string) => {
    const q = quote?.lines.find((l) => l.lineId === lineId);
    return q
      ? { ratePaise: q.ratePaise, amountPaise: q.amountPaise, currentCatalogRatePaise: q.catalogRatePaise, stalePrice: q.stalePrice, stock: q.stock, inactive: q.inactive }
      : undefined;
  };

  return (
    <>
      <PageHeader back="/owner" title={order ? `Order ${orderNo(order.orderNumber)}` : "Bill review"} eyebrow={order ? `From ${order.createdByName} · ${timeAgo(order.submittedAt ?? order.createdAt)}` : undefined} />
      <div className="flex flex-1 flex-col gap-4 px-5">
        {loading && <Skeleton className="h-48 rounded-card" />}
        {(error || (!loading && !order)) && <Banner tone="error">{error ?? "Order not found."}</Banner>}
        {order && (
          <>
            <div className="flex items-center gap-2">
              <StatusTag status={order.status} />
              <span className="text-caption text-muted">Created {formatDateTime(order.createdAt)}</span>
            </div>
            {order.status === "FINALIZED" && (
              <LinkButton href={`/owner/bills/${order.orderId}`} icon={<ReceiptText className="size-5" aria-hidden />} block>
                View receipt
              </LinkButton>
            )}
            {order.status === "DRAFT" && order.createdBy === session.user?.uid && (
              <LinkButton href={`/owner/orders/new?order=${order.orderId}`} block>
                Continue editing
              </LinkButton>
            )}
            {order.status === "RETURNED_FOR_CORRECTION" && <Banner tone="info">Returned to {order.createdByName}{order.returnNote ? `: “${order.returnNote}”` : ""}</Banner>}
            {quoteError && <Banner tone="error">{quoteError}</Banner>}

            {reviewing && quote && quote.blocking.length > 0 && (
              <Banner tone="warn">
                <p className="font-semibold">Before billing:</p>
                <ul className="mt-1 flex flex-col">
                  {quote.blocking.slice(0, 6).map((b, i) => (
                    <li key={i}>
                      {b.lineId ? (
                        <a href={`#line-${b.lineId}`} className="inline-flex min-h-11 items-center underline underline-offset-2">{b.message}</a>
                      ) : (
                        b.message
                      )}
                    </li>
                  ))}
                </ul>
              </Banner>
            )}

            <LineList label="Bill items">
              {order.items.map((line) => (
                <LineRow key={line.lineId} line={line} mode={reviewing ? "review" : "readonly"} role="OWNER" busy={busy} extras={extrasFor(line.lineId)} onAction={(a) => void act(a)} onFind={() => setFindFor(line.lineId)} />
              ))}
            </LineList>
            {reviewing && (
              <Button variant="soft" size="md" icon={<Plus className="size-4" aria-hidden />} onClick={() => setPickerOpen(true)}>
                Add item
              </Button>
            )}

            {reviewing && quote && (
              <Card className="flex flex-col gap-4">
                <Field label="Discount (₹, optional)" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/[^0-9.]/g, ""))} hint="Applied to the bill total" />
                <div className="flex flex-col gap-2">
                  <p className="text-body-sm font-medium text-ink-soft">Payment method</p>
                  <Segmented label="Payment method" value={method} onChange={setMethod} options={[{ value: "CASH", label: "Cash" }, { value: "UPI", label: "UPI" }, { value: "OTHER", label: "Other" }]} />
                  <Segmented label="Payment status" value={payStatus} onChange={setPayStatus} options={[{ value: "RECEIVED", label: "Received" }, { value: "PENDING", label: "Not yet paid" }]} />
                  <p className="text-caption text-muted">Recorded only — BoloCart does not process payments.</p>
                </div>
              </Card>
            )}

            {quote && (!reviewing || quote.taxEnabled || discountPaise > 0) && (
              <Card className="flex flex-col gap-2">
                <Row label="Subtotal" paise={quote.subtotalPaise} />
                {quote.taxEnabled && <Row label="Tax (as configured per product)" paise={quote.taxPaise} />}
                {discountPaise > 0 && <Row label="Discount" paise={-discountPaise} />}
                <div className="mt-1 flex items-end justify-between border-t border-hairline pt-3">
                  <span className="text-headline font-semibold">Total</span>
                  <Money paise={Math.max(0, finalTotal)} className="text-price font-bold" />
                </div>
                {discountPaise > quote.totalPaise && <p className="text-caption text-coral-text">Discount can&apos;t be more than the bill.</p>}
              </Card>
            )}

            {reviewing && (
              <>
                <div className="flex flex-wrap gap-2 [&>*]:w-auto [&>*]:flex-[1_0_auto]">
                  {order.createdBy !== session.user?.uid && (
                    <Button variant="outline" size="md" block icon={<RotateCcw className="size-4" aria-hidden />} disabled={busy} onClick={() => setReturnOpen(true)}>
                      Return to helper
                    </Button>
                  )}
                  <Button variant="danger" size="md" block icon={<CircleSlash className="size-4" aria-hidden />} disabled={busy} onClick={() => setCancelOpen(true)}>
                    Cancel order
                  </Button>
                </div>
                <div className="dock-spacer" />
                <DockPanel>
                  <div className="flex flex-wrap items-center gap-2 pl-1">
                  <div className="min-w-min flex-[999]">
                    <p className="text-caption text-muted">{discountPaise > 0 ? "After discount" : "Total"}</p>
                    <Money paise={Math.max(0, finalTotal)} className="block text-title-2 font-bold" />
                  </div>
                  <Button className="min-h-14 flex-[1_0_auto] px-5" loading={busy} disabled={!quote || quote.blocking.length > 0 || discountPaise > (quote?.totalPaise ?? 0)} onClick={() => void finalize()}>
                    Finalize bill
                  </Button>
                  </div>
                </DockPanel>
              </>
            )}
          </>
        )}
      </div>

      <ProductPicker open={pickerOpen} onClose={() => setPickerOpen(false)} catalog={catalog} onAdd={(productId, quantity, unit) => void act([{ type: "add_product", productId, quantity, unit }])} />
      <ProductPicker open={findFor !== null} onClose={() => setFindFor(null)} catalog={catalog} onPick={(productId) => void act([{ type: "resolve_clarification", lineId: findFor!, productId }])} />
      <Sheet
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        title="Return for correction"
        footer={
          <Button block disabled={!note.trim()} loading={busy} onClick={() => void sendBack()}>
            Send back to helper
          </Button>
        }
      >
        <Field label="What should the helper fix?" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Customer wanted 1 kg atta, not 500 g" />
      </Sheet>
      <Sheet
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this order?"
        footer={
          <div className="flex gap-2">
            <Button variant="outline" block onClick={() => setCancelOpen(false)}>
              Keep
            </Button>
            <Button variant="danger" block loading={busy} onClick={() => void cancel()}>
              Cancel order
            </Button>
          </div>
        }
      >
        <p className="flex items-start gap-2 text-body-sm text-ink-soft">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-sun-text" aria-hidden />
          No bill is created and inventory stays the same.
        </p>
      </Sheet>
    </>
  );
}

function Row({ label, paise }: { label: string; paise: number }) {
  return (
    <div className="flex items-center justify-between text-body-sm">
      <span className="text-ink-soft">{label}</span>
      <Money paise={paise} className="font-semibold" />
    </div>
  );
}
