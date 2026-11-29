"use client";
import { useState } from "react";
import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { Inbox } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession } from "@/components/providers";
import { EmptyState, Segmented, Skeleton } from "@/components/ui";
import { OrderQueueCard } from "@/components/owner/order-card";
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
      ? query(collection(clientDb(), `stores/${sid}/orders`), where("status", "==", tab), orderBy("submittedAt", "asc"), limit(100))
      : tab === "ALL"
        ? query(collection(clientDb(), `stores/${sid}/orders`), orderBy("updatedAt", "desc"), limit(50))
        : query(collection(clientDb(), `stores/${sid}/orders`), where("status", "==", tab), orderBy("updatedAt", "desc"), limit(50)),
  );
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
        {!list.loading && list.data.length === 0 && <EmptyState icon={<Inbox className="size-6" />} title="Nothing here" />}
        <ul className="flex flex-col gap-3">
          {list.data.map((o) => (
            <OrderQueueCard key={o.orderId} order={o} showStatus={tab === "ALL"} />
          ))}
        </ul>
      </div>
    </>
  );
}
