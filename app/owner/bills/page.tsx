"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { ChevronRight, ReceiptText, Search } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession } from "@/components/providers";
import { Card, EmptyState, Money, Skeleton, Tag } from "@/components/ui";
import { clientDb } from "@/lib/client/firebase";
import { useQueryLive } from "@/lib/client/hooks";
import { formatDateTime, istDateKey } from "@/lib/client/format";
import type { InvoiceView } from "@/lib/client/types";

export default function BillHistory() {
  const session = useSession();
  const sid = session.storeId!;
  const [date, setDate] = useState(istDateKey());
  const [all, setAll] = useState(false);
  const [q, setQ] = useState("");
  const list = useQueryLive<InvoiceView>(`bills:${sid}:${all ? "all" : date}`, () =>
    all
      ? query(collection(clientDb(), `stores/${sid}/invoices`), orderBy("createdAt", "desc"), limit(100))
      : query(collection(clientDb(), `stores/${sid}/invoices`), where("businessDate", "==", date), orderBy("createdAt", "desc")),
  );
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return list.data;
    return list.data.filter((i) => i.receiptNumber.toLowerCase().includes(term) || i.itemSnapshots.some((s) => s.name.toLowerCase().includes(term)) || i.orderCreatedByName.toLowerCase().includes(term));
  }, [list.data, q]);
  const active = list.data.filter((i) => i.status === "ACTIVE");
  const total = active.reduce((s, i) => s + i.totalPaise, 0);

  return (
    <>
      <PageHeader sky title="Bills" eyebrow={session.me?.store?.name} />
      <div className="flex flex-col gap-4 px-5">
        <Card className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-body-sm text-muted">{all ? "Sales (last 100)" : date === istDateKey() ? "Today's sales" : "Sales on date"}</p>
            <Money paise={total} className="text-price font-bold" />
          </div>
          <div>
            <p className="text-body-sm text-muted">Bills</p>
            <p className="tnum text-price font-bold">{active.length}</p>
          </div>
        </Card>
        <div className="flex gap-2">
          <label className="flex-1">
            <span className="sr-only">Date</span>
            <input type="date" value={date} disabled={all} onChange={(e) => setDate(e.target.value)} className="h-12 w-full rounded-md border border-control bg-surface px-3 text-body disabled:opacity-50" />
          </label>
          <button onClick={() => setAll((v) => !v)} aria-pressed={all} className={`h-12 rounded-full px-4 text-body-sm font-semibold ${all ? "bg-sky-100 text-action" : "bg-surface text-ink-soft border border-control"}`}>
            All dates
          </button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-faint" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search receipt no., item or helper" aria-label="Search bills" className="h-12 w-full rounded-md bg-surface pl-12 pr-4 text-body shadow-xs" />
        </div>
        {list.loading && <Skeleton className="h-24 rounded-card" />}
        {list.error && <p className="text-body-sm text-coral-text">{list.error}</p>}
        {!list.loading && filtered.length === 0 && <EmptyState icon={<ReceiptText className="size-6" />} title="No bills here" body="Finalized bills appear here with their receipts." />}
        <ul className="flex flex-col gap-3">
          {filtered.map((i) => (
            <li key={i.invoiceId}>
              <Link href={`/owner/bills/${i.invoiceId}`} className="flex items-center justify-between gap-3 rounded-card border border-hairline bg-surface p-4 shadow-sm active:scale-[0.99]">
                <div className="min-w-0">
                  <p className="text-headline font-semibold">{i.receiptNumber}</p>
                  <p className="text-body-sm text-muted">
                    {formatDateTime(i.createdAt)} · {i.itemSnapshots.length} items · {i.orderCreatedByName}
                  </p>
                  {i.status === "VOIDED" && (
                    <div className="mt-1">
                      <Tag tone="error">Voided</Tag>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Money paise={i.totalPaise} className={`text-headline font-bold ${i.status === "VOIDED" ? "text-faint line-through" : ""}`} />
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
