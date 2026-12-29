"use client";
import { PageHeader, PracticeLink } from "@/components/shell";
import { useSession } from "@/components/providers";
import { OrderComposer } from "@/components/billing/order-composer";

export default function HelperNewOrder() {
  const session = useSession();
  return (
    <>
      <PageHeader sky eyebrow={`${session.me?.store?.name ?? "Store"} · ${session.displayName}`} title="New order" />
      <PracticeLink href="/helper/practice" />
      <OrderComposer mode="helper" />
    </>
  );
}
