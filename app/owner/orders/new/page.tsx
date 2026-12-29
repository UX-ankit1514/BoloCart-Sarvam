"use client";
import { PageHeader, PracticeLink } from "@/components/shell";
import { useSession } from "@/components/providers";
import { OrderComposer } from "@/components/billing/order-composer";

export default function OwnerNewBill() {
  const session = useSession();
  return (
    <>
      <PageHeader sky back="/owner" eyebrow={session.me?.store?.name} title="New voice bill" />
      <PracticeLink href="/owner/orders/practice" />
      <OrderComposer mode="owner" />
    </>
  );
}
