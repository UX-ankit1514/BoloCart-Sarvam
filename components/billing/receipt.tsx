"use client";
import { formatQuantity, formatRate } from "@/lib/domain/units";
import { formatPaise } from "@/lib/domain/money";
import { formatDateTime } from "@/lib/client/format";
import type { InvoiceView } from "@/lib/client/types";
import { Money, Tag } from "@/components/ui";

const PAY_LABEL = { CASH: "Cash", UPI: "UPI", OTHER: "Other" } as const;

/** Printable retail receipt rendered from the immutable invoice snapshot. */
export function ReceiptCard({ invoice }: { invoice: InvoiceView }) {
  return (
    <article id="print-receipt" className="rounded-card border border-hairline bg-surface p-5 shadow-sm" aria-label={`Receipt ${invoice.receiptNumber}`}>
      <header className="border-b border-dashed border-control pb-3 text-center">
        <p className="text-title-3 font-semibold">{invoice.storeSnapshot.name}</p>
        {invoice.storeSnapshot.address && <p className="text-caption text-muted">{invoice.storeSnapshot.address}</p>}
        {invoice.storeSnapshot.gstin && <p className="text-caption text-muted">GSTIN {invoice.storeSnapshot.gstin}</p>}
        <p className="mt-2 text-body-sm font-semibold">Receipt {invoice.receiptNumber}</p>
        <p className="text-caption text-muted">{formatDateTime(invoice.createdAt)}</p>
        {invoice.status === "VOIDED" && (
          <div className="mt-2">
            <Tag tone="error">VOIDED — {invoice.void?.reason}</Tag>
          </div>
        )}
      </header>
      <table className="mt-3 w-full text-body-sm">
        <thead>
          <tr className="text-left text-caption text-muted">
            <th className="pb-1 font-medium">Item</th>
            <th className="pb-1 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.itemSnapshots.map((s) => (
            <tr key={s.lineId} className="align-top">
              <td className="py-1.5 pr-2">
                <p className="font-medium">
                  {s.name}
                  {s.variant ? ` · ${s.variant}` : ""}
                </p>
                <p className="text-caption text-muted">
                  {formatQuantity(s.quantityBaseUnits, s.baseUnit, s.sellUnit)} × {formatRate(s.ratePaise, s.sellUnit)}
                  {s.priceSource === "OVERRIDE" ? " (approved rate)" : ""}
                </p>
              </td>
              <td className="tnum py-1.5 text-right font-semibold">{formatPaise(s.amountPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-col gap-1 border-t border-dashed border-control pt-3 text-body-sm">
        <div className="flex justify-between">
          <span className="text-ink-soft">Subtotal</span>
          <Money paise={invoice.subtotalPaise} />
        </div>
        {invoice.taxEnabled && invoice.taxPaise > 0 && (
          <div className="flex justify-between">
            <span className="text-ink-soft">Tax (incl./added per item)</span>
            <Money paise={invoice.taxPaise} />
          </div>
        )}
        {invoice.discountPaise > 0 && (
          <div className="flex justify-between">
            <span className="text-ink-soft">Discount</span>
            <Money paise={-invoice.discountPaise} />
          </div>
        )}
        <div className="mt-1 flex items-end justify-between">
          <span className="text-headline font-semibold">Total</span>
          <Money paise={invoice.totalPaise} className="text-price font-bold" />
        </div>
        <p className="text-caption text-muted">
          Payment: {PAY_LABEL[invoice.paymentMethod]} · {invoice.paymentStatus === "RECEIVED" ? "recorded as received" : "not yet paid"}
        </p>
      </div>
      <footer className="mt-3 border-t border-dashed border-control pt-3 text-center text-caption text-muted">
        Retail receipt (demo) — not a GST tax invoice. Billed by {invoice.finalizedByName}. Powered by BoloCart.
      </footer>
    </article>
  );
}

export function receiptText(invoice: InvoiceView): string {
  const lines = invoice.itemSnapshots.map(
    (s) => `• ${s.name}${s.variant ? ` ${s.variant}` : ""} — ${formatQuantity(s.quantityBaseUnits, s.baseUnit, s.sellUnit)} × ${formatRate(s.ratePaise, s.sellUnit)} = ${formatPaise(s.amountPaise)}`,
  );
  return [
    `*${invoice.storeSnapshot.name}*`,
    `Receipt ${invoice.receiptNumber} · ${formatDateTime(invoice.createdAt)}`,
    ...lines,
    invoice.discountPaise ? `Discount: ${formatPaise(invoice.discountPaise)}` : null,
    invoice.taxEnabled && invoice.taxPaise ? `Tax: ${formatPaise(invoice.taxPaise)}` : null,
    `*Total: ${formatPaise(invoice.totalPaise)}*`,
    `Payment: ${PAY_LABEL[invoice.paymentMethod]}${invoice.paymentStatus === "RECEIVED" ? " (received)" : " (pending)"}`,
    "Retail receipt — not a GST invoice. Thank you!",
  ]
    .filter(Boolean)
    .join("\n");
}
