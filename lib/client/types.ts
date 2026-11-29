// Client views of Firestore documents (timestamps converted to epoch millis).
import type { CatalogProduct, HistoryEntry, OrderLine, OrderStatus, PaymentMethod, PaymentStatus, Product, Role } from "@/lib/domain/types";

export interface OrderView {
  orderId: string;
  storeId: string;
  orderNumber: number;
  createdBy: string;
  createdByName: string;
  createdByRole: Role;
  status: OrderStatus;
  revision: number;
  items: OrderLine[];
  history: HistoryEntry[];
  submissionId: string | null;
  submittedAt: number | null;
  finalizedAt: number | null;
  returnNote: string | null;
  cancelReason: string | null;
  invoiceId: string | null;
  estimatedTotalPaise: number;
  itemCount: number;
  warnings: { unresolved: number; pendingOverrides: number; unusual: number };
  lastHeard: { text: string; source: string; at: number } | null;
  totalPaise?: number;
  createdAt: number;
  updatedAt: number;
}

export interface InvoiceView {
  invoiceId: string;
  orderId: string;
  receiptNumber: string;
  orderNumber: number;
  storeSnapshot: { name: string; address: string | null; contactNumber: string | null; gstin: string | null };
  itemSnapshots: {
    lineId: string;
    productId: string;
    name: string;
    variant: string | null;
    quantityBaseUnits: number;
    baseUnit: "g" | "ml" | "unit";
    sellUnit: CatalogProduct["sellUnit"];
    unitsPerSellUnit: number;
    ratePaise: number;
    catalogRatePaise: number;
    amountPaise: number;
    taxPaise: number;
    taxMode: string;
    taxRateBasisPoints: number;
    priceSource: "CATALOG" | "OVERRIDE";
  }[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  taxEnabled: boolean;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  finalizedByName: string;
  orderCreatedByName: string;
  businessDate: string;
  status: "ACTIVE" | "VOIDED";
  void: { reason: string; voidedByName?: string; voidedAt: number; returnedItems: { productId: string; quantityBaseUnits: number }[] } | null;
  createdAt: number;
}

export type ProductView = Product & { createdAt: number; updatedAt: number };

export interface MovementView {
  movementId: string;
  productId: string;
  productName: string;
  movementType: string;
  quantityDeltaBaseUnits: number;
  previousStock: number;
  remainingStock: number;
  reason: string;
  performedByName: string;
  createdAt: number;
}

export interface MemberView {
  userId: string;
  role: Role;
  status: "ACTIVE" | "REVOKED";
  displayName: string;
  email: string | null;
  createdAt: number;
  revokedAt: number | null;
}

export interface ReceiptView {
  receiptId: string;
  status: "DRAFT" | "CONFIRMED";
  revision: number;
  lines: OrderLine[];
  history: HistoryEntry[];
  lastHeard: { text: string; source: string; at: number } | null;
  createdAt: number;
  confirmedAt: number | null;
}
