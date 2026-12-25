"use client";
import { AlertTriangle } from "lucide-react";
import { LinkButton, Money, StatusTag, Tag } from "@/components/ui";
import { orderNo, timeAgo } from "@/lib/client/format";
import { formatQuantity } from "@/lib/domain/units";
import type { OrderView } from "@/lib/client/types";

/** Who sent it, what is in it, what it comes to. Enough to match the card to the customer at the counter. */
export function OrderQueueCard({ order, showStatus }: { order: OrderView; showStatus?: boolean }) {
  const w = order.warnings ?? { unresolved: 0, pendingOverrides: 0, unusual: 0 };
  const flags = w.unresolved + w.pendingOverrides + w.unusual;
  const contents = order.items.slice(0, 3).map((l) => `${l.productName ?? l.query}${l.productId && l.quantityBaseUnits ? ` ${l.baseUnit === "unit" ? `× ${l.quantityBaseUnits}` : formatQuantity(l.quantityBaseUnits, l.baseUnit, l.sellUnit)}` : ""}`);
  const more = order.items.length - contents.length;
  return (
    <li className="rounded-card border border-hairline bg-surface p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-headline font-semibold [overflow-wrap:anywhere]">{order.createdByName}</p>
          <p className="text-body-sm text-muted">Order {orderNo(order.orderNumber)} · {timeAgo(order.submittedAt ?? order.updatedAt)}</p>
        </div>
        <Money paise={order.totalPaise ?? order.estimatedTotalPaise} className="shrink-0 text-title-2 font-bold" />
      </div>
      <p className="mt-2 text-body-sm text-ink-soft [overflow-wrap:anywhere]" dir="auto">
        {contents.join(", ") || "No items"}
        {more > 0 && ` + ${more} more`}
      </p>
      {(flags > 0 || showStatus) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {showStatus && <StatusTag status={order.status} />}
          {w.unresolved > 0 && <Tag tone="warn" icon={<AlertTriangle className="size-3" />}>{w.unresolved} to resolve</Tag>}
          {w.pendingOverrides > 0 && <Tag tone="warn">{w.pendingOverrides} price {w.pendingOverrides === 1 ? "proposal" : "proposals"}</Tag>}
          {w.unusual > 0 && <Tag tone="warn">Unusual quantity</Tag>}
        </div>
      )}
      <LinkButton href={`/owner/orders/${order.orderId}`} variant={order.status === "PENDING_REVIEW" ? "primary" : "outline"} size="md" block className="mt-3">
        {order.status === "PENDING_REVIEW" ? "Review bill" : "Open"}
      </LinkButton>
    </li>
  );
}
