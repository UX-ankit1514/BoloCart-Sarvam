"use client";
import { use } from "react";
import { PageHeader } from "@/components/shell";
import { useSession } from "@/components/providers";
import { Banner, Card, LinkButton, Money, Skeleton, StatusTag } from "@/components/ui";
import { LineCard } from "@/components/billing/line-card";
import { useDocLive } from "@/lib/client/hooks";
import { formatDateTime, orderNo } from "@/lib/client/format";
import type { OrderView } from "@/lib/client/types";

export default function HelperOrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const session = useSession();
  const { data: o, loading, error } = useDocLive<OrderView>(`stores/${session.storeId}/orders/${id}`);
  return (
    <>
      <PageHeader back="/helper/orders" title={o ? `Order ${orderNo(o.orderNumber)}` : "Order"} eyebrow={o ? formatDateTime(o.createdAt) : undefined} />
      <div className="flex flex-col gap-4 px-5">
        {loading && <Skeleton className="h-40 rounded-card" />}
        {(error || (!loading && !o)) && <Banner tone="error">{error ?? "Order not found."}</Banner>}
        {o && (
          <>
            <Card className="flex items-center justify-between">
              <div>
                <StatusTag status={o.status} />
                <p className="mt-2 text-body-sm text-muted">{o.status === "FINALIZED" ? "Final bill" : "Estimated total"}</p>
                <Money paise={o.totalPaise ?? o.estimatedTotalPaise} className="text-price font-bold" />
              </div>
              {(o.status === "DRAFT" || o.status === "RETURNED_FOR_CORRECTION") && (
                <LinkButton href={`/helper?order=${o.orderId}`} size="md">
                  {o.status === "DRAFT" ? "Continue" : "Fix & resend"}
                </LinkButton>
              )}
            </Card>
            {o.returnNote && o.status === "RETURNED_FOR_CORRECTION" && <Banner tone="warn">Owner&apos;s note: “{o.returnNote}”</Banner>}
            <ul className="flex flex-col gap-3">
              {o.items.map((l) => (
                <LineCard key={l.lineId} line={l} mode="readonly" role="HELPER" onAction={() => undefined} />
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
