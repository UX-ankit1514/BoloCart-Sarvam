import { notFound } from "next/navigation";
import { PracticeOrder } from "@/components/billing/practice-order";
import { getPublicConfig } from "@/lib/server/config";

export const dynamic = "force-dynamic";

/** Outside the no-key emulator demo this address does not exist. */
export default function OwnerPractice() {
  if (!getPublicConfig().practice) notFound();
  return <PracticeOrder exitTo="/owner/orders/new" />;
}
