"use client";
import { useState } from "react";
import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { Inbox } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession } from "@/components/providers";
import { EmptyState, Segmented, Skeleton } from "@/components/ui";
import { OrderQueueCard } from "@/components/owner/order-card";
import { PendingQueue, QUEUE_LIMIT, useArrivalToast } from "@/components/owner/pending-queue";
import { clientDb } from "@/lib/client/firebase";
import { useQueryLive } from "@/lib/client/hooks";
import type { OrderView } from "@/lib/client/types";

type Tab = "PENDING_REVIEW" | "RETURNED_FOR_CORRECTION" | "ALL";

export default function OwnerOrders() {
  const session = useSession();
  const sid = session.storeId!;
  const [tab, setTab] = useState<Tab>("PENDING_REVIEW");
  const list = useQueryLive<OrderView>(`orders:${sid}:${tab}`, () =>
    tab === "PENDING_REVIEW"
      ? query(collection(clientDb(), `stores/${sid}/orders`), where("status", "==", tab), orderBy("submittedAt", "asc"), limit(QUEUE_LIMIT))
      : tab === "ALL"
        ? query(collection(clientDb(), `stores/${sid}/orders`), orderBy("updatedAt", "desc"), limit(50))
        : query(collection(clientDb(), `stores/${sid}/orders`), where("status", "==", tab), orderBy("updatedAt", "desc"), limit(50)),
  );
  const waiting = tab === "PENDING_REVIEW";
  useArrivalToast(waiting && !list.loading ? list.data : null);
  return (
    <>
      <PageHeader sky back="/owner" title="Orders" />
      <div className="flex flex-col gap-4 px-5">
        <Segmented
          label="Order filter"
          value={tab}
          onChange={setTab}
          options={[
            { value: "PENDING_REVIEW", label: "Pending" },
            { value: "RETURNED_FOR_CORRECTION", label: "Returned" },
            { value: "ALL", label: "Recent" },
          ]}
        />
        {list.loading && <Skeleton className="h-36 rounded-card" />}
        {list.error && <p className="text-body-sm text-coral-text">{list.error}</p>}
        {!list.loading && !list.error && list.data.length === 0 && (
          <EmptyState icon={<Inbox className="size-6" />} title={waiting ? "Nothing waiting" : "Nothing here"} body={waiting ? "Orders your helpers send appear here right away." : undefined} />
        )}
        {waiting && list.data.length > 0 && <PendingQueue orders={list.data} />}
        {!waiting && (
          <ul className="flex flex-col gap-3">
            {list.data.map((o) => (
              <OrderQueueCard key={o.orderId} order={o} showStatus={tab === "ALL"} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
