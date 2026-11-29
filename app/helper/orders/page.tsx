"use client";
import Link from "next/link";
import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { ChevronRight, ScrollText } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession } from "@/components/providers";
import { EmptyState, Money, Skeleton, StatusTag } from "@/components/ui";
import { clientDb } from "@/lib/client/firebase";
import { useQueryLive } from "@/lib/client/hooks";
import { orderNo, timeAgo } from "@/lib/client/format";
import type { OrderView } from "@/lib/client/types";

export default function HelperOrders() {
  const session = useSession();
  const { data, loading, error } = useQueryLive<OrderView>(session.user ? `my-orders:${session.user.uid}` : null, () =>
    query(collection(clientDb(), `stores/${session.storeId}/orders`), where("createdBy", "==", session.user!.uid), orderBy("updatedAt", "desc"), limit(50)),
  );
  return (
    <>
      <PageHeader sky title="My orders" eyebrow="Live status from the owner" />
      <div className="flex flex-col gap-3 px-5">
        {error && <p className="text-body-sm text-coral-text">{error}</p>}
        {loading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-card" />)}
        {!loading && data.length === 0 && <EmptyState icon={<ScrollText className="size-6" />} title="No orders yet" body="Orders you create appear here with their live status." />}
        <ul className="flex flex-col gap-3">
          {data.map((o) => (
            <li key={o.orderId}>
              <Link href={`/helper/orders/${o.orderId}`} className="flex items-center justify-between gap-3 rounded-card border border-hairline bg-surface p-4 shadow-sm active:scale-[0.99]">
                <div className="min-w-0">
                  <p className="text-headline font-semibold">Order {orderNo(o.orderNumber)}</p>
                  <p className="text-body-sm text-muted">
                    {o.itemCount} items · {timeAgo(o.updatedAt)}
                  </p>
                  <div className="mt-1">
                    <StatusTag status={o.status} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Money paise={o.totalPaise ?? o.estimatedTotalPaise} className="text-headline font-bold" />
                  <ChevronRight className="size-5 text-faint" aria-hidden />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
