import { describe, expect, it } from "vitest";
import { buildReceiptMessage, formatBillDate } from "@/lib/client/receipt-message";
import type { InvoiceView } from "@/lib/client/types";

type Item = InvoiceView["itemSnapshots"][number];

function item(over: Partial<Item>): Item {
  return {
    lineId: "l1",
    productId: "p1",
    name: "Item",
    variant: null,
    quantityBaseUnits: 1,
    baseUnit: "unit",
    sellUnit: "packet",
    unitsPerSellUnit: 1,
    ratePaise: 1000,
    catalogRatePaise: 1000,
    amountPaise: 1000,
    taxPaise: 0,
    taxMode: "NONE",
    taxRateBasisPoints: 0,
    priceSource: "CATALOG",
    ...over,
  };
}

// 29 Nov 2026 18:45 UTC = 30 Nov 2026, 12:15 AM IST (synthetic fixture).
const CREATED_AT = Date.UTC(2026, 10, 29, 18, 45);

function invoice(over: Partial<InvoiceView> = {}): InvoiceView {
  return {
    invoiceId: "o1",
    orderId: "o1",
    receiptNumber: "BC-000002",
    orderNumber: 42,
    storeSnapshot: { name: "Sharma Kirana Store", address: null, contactNumber: null, gstin: null },
    itemSnapshots: [
      item({ lineId: "a", name: "Maggi Masala Noodles", variant: "35 g", ratePaise: 1000, amountPaise: 1000 }),
      item({ lineId: "b", name: "Chana Dal", baseUnit: "g", sellUnit: "kg", unitsPerSellUnit: 1000, quantityBaseUnits: 500, ratePaise: 8000, amountPaise: 4000 }),
      item({ lineId: "c", name: "Amul Taaza Milk 500 ml", variant: "500 ml", quantityBaseUnits: 2, ratePaise: 2700, amountPaise: 5400 }),
    ],
    subtotalPaise: 10_400,
    discountPaise: 0,
    taxPaise: 0,
    totalPaise: 10_400,
    taxEnabled: false,
    paymentMethod: "CASH",
    paymentStatus: "RECEIVED",
    finalizedByName: "Ramesh",
    orderCreatedByName: "Rahul",
    businessDate: "2026-11-30",
    status: "ACTIVE",
    void: null,
    createdAt: CREATED_AT,
    ...over,
  };
}

describe("WhatsApp receipt message", () => {
  it("formats a paid cash bill as an itemised receipt", () => {
    expect(buildReceiptMessage(invoice())).toBe(
      [
        "🧾 *Sharma Kirana Store*",
        "",
        "*Receipt No:* BC-000002",
        "*Date:* 30 Nov 2026, 12:15 AM",
        "──────────────",
        "*Items (3)*",
        "1) Maggi Masala Noodles 35 g",
        "     1 packet × ₹10.00 = *₹10.00*",
        "2) Chana Dal",
        "     500 g × ₹80.00/kg = *₹40.00*",
        "3) Amul Taaza Milk 500 ml",
        "     2 packets × ₹27.00 = *₹54.00*",
        "──────────────",
        "*Grand Total: ₹104.00*",
        "✅ *Paid* in cash",
        "",
        "Thank you for shopping with us! 🙏",
        "Reply here if anything on this bill needs correcting.",
        "",
        "_Retail receipt · not a GST tax invoice_",
      ].join("\n"),
    );
  });

  it("shows the date in shop time with AM/PM", () => {
    expect(formatBillDate(Date.UTC(2026, 0, 5, 8, 0))).toBe("5 Jan 2026, 1:30 PM");
  });

  it("shows the address, phone and GSTIN only when the store has them", () => {
    const text = buildReceiptMessage(
      invoice({ storeSnapshot: { name: "Billu", address: "Shop 12, Main Market, Pune", contactNumber: "98765 43210", gstin: "27ABCDE1234F1Z5" } }),
    );
    expect(text).toContain("🧾 *Billu*\n_Shop 12, Main Market, Pune_\n📞 98765 43210\nGSTIN: 27ABCDE1234F1Z5\n");
    expect(buildReceiptMessage(invoice())).not.toMatch(/📞|GSTIN/);
  });

  it("breaks down added tax and discount so the lines add up to the total", () => {
    const text = buildReceiptMessage(
      invoice({
        itemSnapshots: [item({ amountPaise: 10_000, ratePaise: 10_000, taxMode: "EXCLUSIVE", taxRateBasisPoints: 500, taxPaise: 500 })],
        subtotalPaise: 10_000,
        taxPaise: 500,
        discountPaise: 300,
        totalPaise: 10_200,
        taxEnabled: true,
      }),
    );
    expect(text).toContain("Items total: ₹100.00\nTax: +₹5.00\nDiscount: −₹3.00\n*Grand Total: ₹102.00*");
  });

  it("notes tax already included in prices without adding it again", () => {
    const text = buildReceiptMessage(
      invoice({
        itemSnapshots: [item({ amountPaise: 10_500, ratePaise: 10_500, taxMode: "INCLUSIVE", taxRateBasisPoints: 500, taxPaise: 500 })],
        subtotalPaise: 10_500,
        taxPaise: 500,
        totalPaise: 10_500,
        taxEnabled: true,
      }),
    );
    expect(text).toContain("*Grand Total: ₹105.00*\n_Includes ₹5.00 tax_");
    expect(text).not.toContain("Items total");
  });

  it("states the amount due when payment is pending", () => {
    expect(buildReceiptMessage(invoice({ paymentStatus: "PENDING", paymentMethod: "UPI" }))).toContain("⏳ *Payment due:* ₹104.00 (UPI)");
    expect(buildReceiptMessage(invoice({ paymentMethod: "UPI" }))).toContain("✅ *Paid* via UPI");
  });

  it("marks a voided bill and strikes out its total", () => {
    const text = buildReceiptMessage(
      invoice({ status: "VOIDED", void: { reason: "Customer returned items", voidedAt: CREATED_AT, returnedItems: [] } }),
    );
    expect(text).toContain("⚠️ *This bill has been cancelled (voided).*");
    expect(text).toContain("*Grand Total:* ~₹104.00~");
    expect(text).not.toContain("Paid");
    expect(text).not.toContain("Customer returned items");
  });

  it("keeps shop-entered text from toggling WhatsApp formatting", () => {
    const text = buildReceiptMessage(
      invoice({
        storeSnapshot: { name: "*Star* _Mart_", address: null, contactNumber: null, gstin: null },
        itemSnapshots: [item({ name: "Lay's ~Magic~ `Masala`\nBig" })],
      }),
    );
    expect(text).toContain("🧾 *Star Mart*");
    expect(text).toContain("1) Lay's Magic Masala Big\n");
  });
});
