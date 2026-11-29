"use client";
import { PageHeader } from "@/components/shell";
import { useSession } from "@/components/providers";
import { OrderComposer } from "@/components/billing/order-composer";

export default function OwnerNewBill() {
  const session = useSession();
  return (
    <>
      <PageHeader sky back="/owner" eyebrow={session.me?.store?.name} title="New voice bill" />
      <OrderComposer mode="owner" />
    </>
  );
}
