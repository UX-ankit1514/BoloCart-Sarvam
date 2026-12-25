"use client";
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { collection, query } from "firebase/firestore";
import { ChevronRight, PackageOpen, PackagePlus, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession } from "@/components/providers";
import { cx, EmptyState, LinkButton, Skeleton, Tag } from "@/components/ui";
import { clientDb } from "@/lib/client/firebase";
import { useQueryLive } from "@/lib/client/hooks";
import { searchCatalog, productLabel } from "@/lib/domain/catalog-match";
import { formatQuantity, formatRate } from "@/lib/domain/units";
import type { ProductView } from "@/lib/client/types";

function Inventory() {
  const session = useSession();
  const sid = session.storeId!;
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("All");
  const [lowOnly, setLowOnly] = useState(params.get("filter") === "low");
  const { data, loading, error } = useQueryLive<ProductView>(`inv:${sid}`, () => query(collection(clientDb(), `stores/${sid}/products`)));
  const categories = useMemo(() => ["All", ...Array.from(new Set(data.map((p) => p.category))).sort()], [data]);
  const list = useMemo(() => {
    let items = q.trim() ? searchCatalog(q, data, 100).map((p) => p as ProductView) : [...data].sort((a, b) => a.name.localeCompare(b.name) || (a.variant ?? "").localeCompare(b.variant ?? ""));
    if (!q.trim()) items = items.filter((p) => p.isActive || true);
    if (category !== "All") items = items.filter((p) => p.category === category);
    if (lowOnly) items = items.filter((p) => p.isActive && p.availableStockBaseUnits <= p.lowStockThresholdBaseUnits);
    return items;
  }, [data, q, category, lowOnly]);
  const lowCount = data.filter((p) => p.isActive && p.availableStockBaseUnits <= p.lowStockThresholdBaseUnits).length;

  return (
    <>
      <PageHeader sky title="Inventory" eyebrow={`${data.length} products`}>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <LinkButton href="/owner/inventory/receive" variant="stock" icon={<PackagePlus className="size-4" aria-hidden />} size="md">
            Receive stock
          </LinkButton>
          <LinkButton href="/owner/inventory/new" variant="outline" icon={<Plus className="size-4" aria-hidden />} size="md">
            Add product
          </LinkButton>
        </div>
      </PageHeader>
      <div className="flex flex-col gap-3 px-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-faint" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" className="h-[52px] w-full rounded-md bg-surface pl-12 pr-4 text-body shadow-xs" />
        </div>
        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]" aria-label="Categories">
          <button onClick={() => setLowOnly((v) => !v)} aria-pressed={lowOnly} className={cx("min-h-11 shrink-0 rounded-full px-4 text-body-sm font-semibold", lowOnly ? "bg-ember-soft text-ember-text" : "border border-control bg-surface text-ink-soft")}>
            Low stock · {lowCount}
          </button>
          {categories.map((c) => (
            <button key={c} onClick={() => setCategory(c)} aria-pressed={category === c} className={cx("min-h-11 shrink-0 rounded-full px-4 text-body-sm font-semibold", category === c ? "bg-sky-100 text-action" : "border border-control bg-surface text-ink-soft")}>
              {c}
            </button>
          ))}
        </div>
        {loading && <Skeleton className="h-40 rounded-card" />}
        {error && <p className="text-body-sm text-coral-text">{error}</p>}
        {!loading && list.length === 0 && <EmptyState icon={<PackageOpen className="size-6" />} title="No products here" body={lowOnly ? "Nothing is running low." : "Add your first product to start billing."} />}
        <ul className="flex flex-col divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface shadow-sm">
          {list.map((p) => {
            const out = p.availableStockBaseUnits <= 0;
            const low = p.availableStockBaseUnits <= p.lowStockThresholdBaseUnits;
            return (
              <li key={p.productId}>
                <Link href={`/owner/inventory/${p.productId}`} className="flex items-center justify-between gap-3 px-4 py-3 active:bg-surface-soft">
                  <div className="min-w-0">
                    <p className="truncate text-body font-semibold">{productLabel(p)}</p>
                    <p className="text-caption text-muted">
                      {p.category} · {formatRate(p.sellingPricePaise, p.sellUnit)}
                    </p>
                    <div className="mt-1 flex gap-1">
                      {!p.isActive && <Tag>Inactive</Tag>}
                      {p.isActive && out && <Tag tone="error">Out of stock</Tag>}
                      {p.isActive && !out && low && <Tag tone="warn">Low stock</Tag>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={cx("tnum text-body font-bold", out ? "text-coral-text" : low ? "text-sun-text" : "text-ink")}>{formatQuantity(p.availableStockBaseUnits, p.baseUnit, p.sellUnit)}</span>
                    <ChevronRight className="size-5 text-faint" aria-hidden />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

export default function InventoryPage() {
  return (
    <Suspense fallback={null}>
      <Inventory />
    </Suspense>
  );
}
