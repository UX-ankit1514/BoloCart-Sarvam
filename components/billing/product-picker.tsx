"use client";
import { useMemo, useState } from "react";
import { Minus, Plus, Search } from "lucide-react";
import type { CatalogProduct, SpokenUnit } from "@/lib/domain/types";
import { productLabel, searchCatalog } from "@/lib/domain/catalog-match";
import { formatRate } from "@/lib/domain/units";
import { Button, Field, IconButton, Sheet } from "@/components/ui";

/** Manual fallback: search the catalog and add an item without voice. */
export function ProductPicker({
  open,
  onClose,
  catalog,
  cached,
  onAdd,
  onPick,
  showPrices = true,
}: {
  open: boolean;
  onClose: () => void;
  catalog: CatalogProduct[];
  cached?: boolean;
  onAdd?: (productId: string, quantity: number, unit: SpokenUnit | null) => void;
  /** Only choose a product (to match a line that already has a quantity). */
  onPick?: (productId: string) => void;
  showPrices?: boolean;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<CatalogProduct | null>(null);
  const [amount, setAmount] = useState("1");
  const [unit, setUnit] = useState<SpokenUnit>("kg");
  const results = useMemo(() => searchCatalog(q, catalog, 20), [q, catalog]);

  const close = () => {
    setQ("");
    setPicked(null);
    setAmount("1");
    onClose();
  };

  const pick = (p: CatalogProduct) => {
    if (onPick) {
      onPick(p.productId);
      return close();
    }
    setPicked(p);
    if (p.baseUnit === "g") {
      setUnit("kg");
      setAmount("0.5");
    } else if (p.baseUnit === "ml") {
      setUnit("l");
      setAmount("1");
    } else {
      setUnit(p.sellUnit);
      setAmount("1");
    }
  };

  const num = Number(amount);
  const valid = Number.isFinite(num) && num > 0 && (picked?.baseUnit !== "unit" || Number.isInteger(num));

  return (
    <Sheet
      open={open}
      onClose={close}
      title={picked ? productLabel(picked) : onPick ? "Find the product" : "Add item"}
      footer={
        picked ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setPicked(null)}>
              Back
            </Button>
            <Button
              block
              disabled={!valid}
              onClick={() => {
                onAdd?.(picked.productId, num, picked.baseUnit === "unit" ? null : unit);
                close();
              }}
            >
              Add item
            </Button>
          </div>
        ) : undefined
      }
    >
      {picked ? (
        <div className="flex flex-col gap-4">
          {showPrices && <p className="text-body-sm text-muted">{formatRate(picked.sellingPricePaise, picked.sellUnit)}{cached ? " · offline price, confirmed when synced" : ""}</p>}
          {picked.baseUnit === "unit" ? (
            <div className="flex items-center justify-center gap-4">
              <IconButton label="Decrease" onClick={() => setAmount(String(Math.max(1, Math.round(num) - 1)))}>
                <Minus className="size-5" />
              </IconButton>
              <span className="tnum min-w-12 text-center text-title-1 font-bold" aria-live="polite">
                {Number.isFinite(num) ? num : 1}
              </span>
              <IconButton label="Increase" onClick={() => setAmount(String(Math.round(num) + 1))}>
                <Plus className="size-5" />
              </IconButton>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {(picked.baseUnit === "g"
                  ? [
                      ["0.25", "kg", "250 g"],
                      ["0.5", "kg", "500 g"],
                      ["1", "kg", "1 kg"],
                      ["2", "kg", "2 kg"],
                      ["5", "kg", "5 kg"],
                    ]
                  : [
                      ["0.5", "l", "500 ml"],
                      ["1", "l", "1 L"],
                      ["2", "l", "2 L"],
                    ]
                ).map(([a, u, label]) => (
                  <button
                    key={label}
                    onClick={() => {
                      setAmount(a);
                      setUnit(u as SpokenUnit);
                    }}
                    className="h-11 rounded-full bg-sky-50 px-4 text-body-sm font-semibold text-sky-800 active:scale-[0.97]"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-end gap-2">
                <Field label="Amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="flex-1" />
                <select aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value as SpokenUnit)} className="h-[52px] rounded-md border border-control bg-surface px-3 text-body">
                  {picked.baseUnit === "g" ? (
                    <>
                      <option value="kg">kg</option>
                      <option value="g">g</option>
                    </>
                  ) : (
                    <>
                      <option value="l">L</option>
                      <option value="ml">ml</option>
                    </>
                  )}
                </select>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-faint" aria-hidden />
            <input
              type="search"
              aria-label="Search products"
              placeholder="Search: chawal, Maggi, dal…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              enterKeyHint="search"
              className="h-[52px] w-full rounded-md bg-surface-soft pl-12 pr-4 text-body focus:bg-surface focus:outline-none focus:ring-2 focus:ring-sky-500"
              autoFocus
            />
          </div>
          {cached && <p className="text-caption text-sun-text">Offline — showing the catalog saved on this device.</p>}
          <ul className="flex flex-col divide-y divide-hairline">
            {results.map((p) => (
              <li key={p.productId}>
                <button onClick={() => pick(p)} className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left active:bg-surface-soft">
                  <span>
                    <span className="block text-body font-medium">{productLabel(p)}</span>
                    <span className="block text-caption text-muted">{p.category}</span>
                  </span>
                  {showPrices && <span className="tnum shrink-0 text-body-sm font-semibold">{formatRate(p.sellingPricePaise, p.sellUnit)}</span>}
                </button>
              </li>
            ))}
            {!results.length && <li className="py-6 text-center text-body-sm text-muted">No matching products. The owner can add new products in Inventory.</li>}
          </ul>
        </div>
      )}
    </Sheet>
  );
}
