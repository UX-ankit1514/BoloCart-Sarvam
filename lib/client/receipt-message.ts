// Customer-facing receipt text for WhatsApp (click-to-chat), the share sheet and "Copy text".
//
// Uses only WhatsApp's own formatting (*bold*, _italic_). No monospace tables:
// they wrap on narrow phones and the ₹ glyph breaks column alignment, so every
// line is "label: value" and reads correctly in any font, and as plain text.
// Items use "1)" rather than "1." so WhatsApp's list formatting cannot renumber them.
import { formatPaise } from "@/lib/domain/money";
import { formatQuantity, SELL_UNIT_LABEL } from "@/lib/domain/units";
import type { InvoiceView } from "@/lib/client/types";

// 14 box-drawing characters fit a 320 px phone bubble even at large font sizes; longer rules wrap.
const DIVIDER = "─".repeat(14);
const INDENT = "     ";

/** Text supplied by the shop (names, address) must not toggle WhatsApp formatting. */
function clean(text: string): string {
  return text.replace(/[*_~`]/g, "").replace(/\s+/g, " ").trim();
}

function money(paise: number): string {
  return formatPaise(paise, { fixed: true });
}

function itemName(item: InvoiceView["itemSnapshots"][number]): string {
  const name = clean(item.name);
  const variant = item.variant ? clean(item.variant) : "";
  return variant && !name.toLowerCase().includes(variant.toLowerCase()) ? `${name} ${variant}` : name;
}

/** Rate per kg/L for loose goods; packaged goods show the plain unit price. */
function rate(item: InvoiceView["itemSnapshots"][number]): string {
  const measured = item.sellUnit === "kg" || item.sellUnit === "g" || item.sellUnit === "l" || item.sellUnit === "ml";
  if (measured || item.unitsPerSellUnit !== 1) {
    return `${money(item.ratePaise)}/${item.sellUnit ? SELL_UNIT_LABEL[item.sellUnit] : "unit"}`;
  }
  return money(item.ratePaise);
}

/** "30 Nov 2026, 12:15 AM" in shop time (IST). */
export function formatBillDate(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(new Date(ms));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("day")} ${part("month")} ${part("year")}, ${part("hour")}:${part("minute")} ${part("dayPeriod").toUpperCase()}`;
}

function paymentLine(invoice: InvoiceView): string {
  if (invoice.paymentStatus === "RECEIVED") {
    if (invoice.paymentMethod === "CASH") return "✅ *Paid* in cash";
    if (invoice.paymentMethod === "UPI") return "✅ *Paid* via UPI";
    return "✅ *Paid*";
  }
  const via = invoice.paymentMethod === "CASH" ? " (cash)" : invoice.paymentMethod === "UPI" ? " (UPI)" : "";
  return `⏳ *Payment due:* ${money(invoice.totalPaise)}${via}`;
}

export function buildReceiptMessage(invoice: InvoiceView): string {
  const store = invoice.storeSnapshot;
  const items = invoice.itemSnapshots;
  const addedTaxPaise = items.filter((i) => i.taxMode === "EXCLUSIVE").reduce((sum, i) => sum + i.taxPaise, 0);
  const includedTaxPaise = items.filter((i) => i.taxMode === "INCLUSIVE").reduce((sum, i) => sum + i.taxPaise, 0);

  const out: string[] = [];
  out.push(`🧾 *${clean(store.name)}*`);
  if (store.address) out.push(`_${clean(store.address)}_`);
  if (store.contactNumber) out.push(`📞 ${clean(store.contactNumber)}`);
  if (store.gstin) out.push(`GSTIN: ${clean(store.gstin)}`);
  out.push("");
  out.push(`*Receipt No:* ${invoice.receiptNumber}`);
  out.push(`*Date:* ${formatBillDate(invoice.createdAt)}`);
  if (invoice.status === "VOIDED") {
    out.push("");
    out.push("⚠️ *This bill has been cancelled (voided).*");
  }
  out.push(DIVIDER);
  out.push(`*Items (${items.length})*`);
  items.forEach((item, index) => {
    out.push(`${index + 1}) ${itemName(item)}`);
    out.push(`${INDENT}${formatQuantity(item.quantityBaseUnits, item.baseUnit, item.sellUnit)} × ${rate(item)} = *${money(item.amountPaise)}*`);
  });
  out.push(DIVIDER);
  if (addedTaxPaise > 0 || invoice.discountPaise > 0) {
    out.push(`Items total: ${money(invoice.subtotalPaise)}`);
    if (addedTaxPaise > 0) out.push(`Tax: +${money(addedTaxPaise)}`);
    if (invoice.discountPaise > 0) out.push(`Discount: −${money(invoice.discountPaise)}`);
  }
  out.push(invoice.status === "VOIDED" ? `*Grand Total:* ~${money(invoice.totalPaise)}~` : `*Grand Total: ${money(invoice.totalPaise)}*`);
  if (includedTaxPaise > 0) out.push(`_Includes ${money(includedTaxPaise)} tax_`);
  if (invoice.status === "ACTIVE") out.push(paymentLine(invoice));
  out.push("");
  out.push("Thank you for shopping with us! 🙏");
  out.push("Reply here if anything on this bill needs correcting.");
  out.push("");
  out.push("_Retail receipt · not a GST tax invoice_");
  return out.join("\n");
}
