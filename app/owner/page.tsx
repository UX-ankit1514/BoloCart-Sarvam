"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { AlertCircle, Bell, ChevronRight, Inbox, Mic, Settings } from "lucide-react";
import { DemoBadge } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { IconButton, LinkButton, Money, Sheet, Skeleton, StatusTag } from "@/components/ui";
import { OrderQueueCard } from "@/components/owner/order-card";
import { clientDb } from "@/lib/client/firebase";
import { useQueryLive } from "@/lib/client/hooks";
import { istDateKey, istGreeting, orderNo, timeAgo } from "@/lib/client/format";
import type { InvoiceView, OrderView, ProductView } from "@/lib/client/types";

export default function OwnerHome() {
  const session = useSession();
  const toast = useToast();
  const sid = session.storeId!;
  const today = istDateKey();
  const pending = useQueryLive<OrderView>(`pending:${sid}`, () =>
    query(collection(clientDb(), `stores/${sid}/orders`), where("status", "==", "PENDING_REVIEW"), orderBy("submittedAt", "asc"), limit(100)),
  );
  const invoices = useQueryLive<InvoiceView>(`today:${sid}:${today}`, () =>
    query(collection(clientDb(), `stores/${sid}/invoices`), where("businessDate", "==", today), orderBy("createdAt", "desc")),
  );
  const products = useQueryLive<ProductView>(`products:${sid}`, () => query(collection(clientDb(), `stores/${sid}/products`)));
  const recent = useQueryLive<OrderView>(`recent:${sid}`, () => query(collection(clientDb(), `stores/${sid}/orders`), orderBy("updatedAt", "desc"), limit(15)));
  const [bellOpen, setBellOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(() => (typeof window === "undefined" ? 0 : Number(localStorage.getItem(`bolocart:seen:${sid}`) ?? 0)));

  // In-app notification when a new order arrives (no refresh needed).
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (pending.loading) return;
    const ids = new Set(pending.data.map((o) => o.orderId));
    if (known.current) {
      for (const o of pending.data) if (!known.current.has(o.orderId)) toast.show(`New order ${orderNo(o.orderNumber)} from ${o.createdByName}`, "success");
    }
    known.current = ids;
  }, [pending.data, pending.loading, toast]);

  const active = invoices.data.filter((i) => i.status === "ACTIVE");
  const sales = active.reduce((s, i) => s + i.totalPaise, 0);
  const low = useMemo(() => products.data.filter((p) => p.isActive && p.availableStockBaseUnits <= p.lowStockThresholdBaseUnits), [products.data]);
  const unseen = recent.data.some((o) => o.status === "PENDING_REVIEW" && (o.submittedAt ?? 0) > seenAt);

  // Rush hour puts the queue first; a quiet counter puts the mic first.
  const busyCounter = pending.data.length > 0;

  return (
    <>
      <header className="sky-header px-5 pb-5 pt-[calc(20px+env(safe-area-inset-top,0px))]">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-body-sm text-ink-soft">{session.me?.store?.name}</p>
          <div className="flex shrink-0 items-center gap-2">
            <DemoBadge />
            <Link href="/owner/settings" aria-label="Settings and profile" className="inline-flex size-11 items-center justify-center rounded-[14px] border border-hairline bg-surface shadow-xs active:scale-[0.97]">
              <Settings className="size-5" aria-hidden />
            </Link>
            <IconButton
              label="Notifications"
              badge={unseen}
              onClick={() => {
                setBellOpen(true);
                const now = Date.now();
                localStorage.setItem(`bolocart:seen:${sid}`, String(now));
                setSeenAt(now);
              }}
            >
              <Bell className="size-5" />
            </IconButton>
          </div>
        </div>
        <div className="mt-1 flex items-end justify-between gap-3">
          <h1 className="text-title-2 font-semibold">{busyCounter ? "Orders waiting" : istGreeting()}</h1>
          {busyCounter && (
            <span className="rounded-full bg-ember-soft px-3 py-1 text-body-sm font-semibold text-ember-text" role="status">
              {pending.data.length} pending
            </span>
          )}
        </div>
        <Link href="/owner/bills" aria-label="Today's bills" className="mt-3 flex min-h-14 items-center justify-between gap-3 rounded-md border border-hairline bg-surface px-4 py-2 shadow-xs active:scale-[0.99]">
          <span>
            <span className="block text-caption text-muted">Today&apos;s sales</span>
            {invoices.loading ? <Skeleton className="h-6 w-20" /> : <Money paise={sales} className="block text-stat font-bold" />}
          </span>
          <span className="text-right">
            <span className="block text-caption text-muted">Bills</span>
            {invoices.loading ? <Skeleton className="h-6 w-8" /> : <span className="tnum block text-stat font-bold">{active.length}</span>}
          </span>
        </Link>
        {!busyCounter && (
          <LinkButton href="/owner/orders/new" block className="mt-4 min-h-16 text-headline" icon={<Mic className="size-6" aria-hidden />}>
            New voice bill
          </LinkButton>
        )}
      </header>

      <div className="flex flex-col gap-4 px-5">
        <section aria-labelledby="incoming" className="flex flex-col gap-3">
          <h2 id="incoming" className={busyCounter ? "sr-only" : "text-headline font-semibold"}>
            Incoming orders
          </h2>
          {pending.error && <p className="text-body-sm text-coral-text">{pending.error}</p>}
          {pending.loading ? (
            <Skeleton className="h-36 rounded-card" />
          ) : pending.data.length === 0 ? (
            <p className="flex items-center gap-3 rounded-card border border-dashed border-control px-4 py-4 text-body-sm text-muted">
              <Inbox className="size-5 shrink-0" aria-hidden />
              Nothing waiting. Orders your helpers send appear here right away.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {pending.data.map((o) => (
                <OrderQueueCard key={o.orderId} order={o} />
              ))}
            </ul>
          )}
        </section>
        {busyCounter && (
          <LinkButton href="/owner/orders/new" variant="outline" size="md" block icon={<Mic className="size-5" aria-hidden />}>
            New voice bill
          </LinkButton>
        )}

        {products.loading ? (
          <Skeleton className="h-16 rounded-md" />
        ) : (
        <Link href="/owner/inventory?filter=low" className="flex items-center gap-3 border-b border-hairline py-4 active:opacity-80">
          <AlertCircle className={low.length ? "size-6 text-ember" : "size-6 text-meadow"} aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-headline font-semibold">{low.length ? `${low.length} ${low.length === 1 ? "product" : "products"} running low` : "Stock looks healthy"}</p>
            <p className="text-body-sm text-muted">{low.length ? low.slice(0, 3).map((p) => p.name).join(", ") : "Check your inventory"}</p>
          </div>
          <ChevronRight className="size-5 text-faint" aria-hidden />
        </Link>
        )}
        <Link href="/owner/orders" className="flex min-h-11 items-center gap-2 text-body-sm font-medium text-ink-soft hover:text-action">
          All orders (drafts, returned, closed) <ChevronRight className="size-4" aria-hidden />
        </Link>
      </div>

      <Sheet open={bellOpen} onClose={() => setBellOpen(false)} title="Recent activity">
        <ul className="flex flex-col divide-y divide-hairline">
          {recent.data.map((o) => (
            <li key={o.orderId}>
              <Link href={`/owner/orders/${o.orderId}`} className="flex items-center justify-between gap-3 py-3" onClick={() => setBellOpen(false)}>
                <div>
                  <p className="text-body font-medium">
                    Order {orderNo(o.orderNumber)} · {o.createdByName}
                  </p>
                  <p className="text-caption text-muted">{timeAgo(o.updatedAt)}</p>
                </div>
                <StatusTag status={o.status} />
              </Link>
            </li>
          ))}
          {!recent.data.length && <li className="py-6 text-center text-body-sm text-muted">Nothing yet today.</li>}
        </ul>
      </Sheet>
    </>
  );
}
