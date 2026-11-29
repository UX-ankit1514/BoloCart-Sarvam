"use client";
import { AlertTriangle } from "lucide-react";
import { LinkButton, Money, StatusTag, Tag } from "@/components/ui";
import { orderNo, timeAgo } from "@/lib/client/format";
import type { OrderView } from "@/lib/client/types";

/** Incoming order card (wireframe: Order #0042 · ₹220 · From Rahul · 4 products · Review bill). */
export function OrderQueueCard({ order, showStatus }: { order: OrderView; showStatus?: boolean }) {
  const w = order.warnings ?? { unresolved: 0, pendingOverrides: 0, unusual: 0 };
  const flags = w.unresolved + w.pendingOverrides + w.unusual;
  return (
    <li className="rounded-card border border-hairline bg-surface p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-headline font-semibold">Order {orderNo(order.orderNumber)}</p>
          <Money paise={order.estimatedTotalPaise} className="text-title-3 font-bold" />
        </div>
        <span className="text-caption text-muted">{timeAgo(order.submittedAt ?? order.updatedAt)}</span>
      </div>
      <p className="mt-2 text-body-sm text-muted">
        From {order.createdByName} · {order.itemCount} {order.itemCount === 1 ? "product" : "products"}
      </p>
      {(flags > 0 || showStatus) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {showStatus && <StatusTag status={order.status} />}
          {w.unresolved > 0 && <Tag tone="warn" icon={<AlertTriangle className="size-3" />}>{w.unresolved} to resolve</Tag>}
          {w.pendingOverrides > 0 && <Tag tone="warn">{w.pendingOverrides} price {w.pendingOverrides === 1 ? "proposal" : "proposals"}</Tag>}
          {w.unusual > 0 && <Tag tone="warn">Unusual quantity</Tag>}
        </div>
      )}
      <LinkButton href={`/owner/orders/${order.orderId}`} variant={order.status === "PENDING_REVIEW" ? "night" : "outline"} size="md" block className="mt-4">
        {order.status === "PENDING_REVIEW" ? "Review bill" : "Open"}
      </LinkButton>
    </li>
  );
}
