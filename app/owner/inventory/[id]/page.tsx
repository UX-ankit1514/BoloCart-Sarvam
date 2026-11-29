"use client";
import { use, useState } from "react";
import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { ArrowDownRight, ArrowUpRight, PackageMinus, Pencil } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { Banner, Button, Card, Field, Segmented, SelectField, Sheet, Skeleton, Tag } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";
import { clientDb } from "@/lib/client/firebase";
import { useDocLive, useQueryLive } from "@/lib/client/hooks";
import { newId } from "@/lib/client/ids";
import { formatDateTime } from "@/lib/client/format";
import { formatQuantity, formatRate } from "@/lib/domain/units";
import { productLabel } from "@/lib/domain/catalog-match";
import type { MovementView, ProductView } from "@/lib/client/types";

const MOVEMENT_LABEL: Record<string, string> = {
  OPENING_STOCK: "Opening stock",
  STOCK_RECEIVED: "Stock received",
  SALE: "Sale",
  SALE_RETURN: "Returned",
  WASTAGE: "Wastage",
  ADJUSTMENT: "Adjustment",
};

export default function ProductDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const session = useSession();
  const toast = useToast();
  const sid = session.storeId!;
  const { data: p, loading } = useDocLive<ProductView>(`stores/${sid}/products/${id}`);
  const moves = useQueryLive<MovementView>(`moves:${sid}:${id}`, () =>
    query(collection(clientDb(), `stores/${sid}/stockMovements`), where("productId", "==", id), orderBy("createdAt", "desc"), limit(30)),
  );
  const [priceOpen, setPriceOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [adjOpen, setAdjOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const unit = p ? (p.baseUnit === "g" ? "kg" : p.baseUnit === "ml" ? "L" : "units") : "";
  const toBase = (v: number) => (p?.baseUnit === "unit" ? Math.round(v) : Math.round(v * 1000));

  async function patch(body: Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      await api(`/api/products/${id}`, { method: "PATCH", body });
      toast.show(done, "success");
      return true;
    } catch (e) {
      toast.show(errorMessage(e), "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Skeleton className="m-5 h-60 rounded-card" />;
  if (!p) return <div className="p-5"><Banner tone="error">Product not found.</Banner></div>;
  const low = p.availableStockBaseUnits <= p.lowStockThresholdBaseUnits;

  return (
    <>
      <PageHeader back="/owner/inventory" title={productLabel(p)} eyebrow={p.category} />
      <div className="flex flex-col gap-4 px-5">
        <Card className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-body-sm text-muted">In stock</p>
            <p className="tnum text-price font-bold">{formatQuantity(p.availableStockBaseUnits, p.baseUnit, p.sellUnit)}</p>
            {p.availableStockBaseUnits <= 0 ? <Tag tone="error">Out of stock</Tag> : low ? <Tag tone="warn">Low stock</Tag> : <Tag tone="success">Healthy</Tag>}
          </div>
          <div>
            <p className="text-body-sm text-muted">Selling price</p>
            <p className="tnum text-price font-bold">{formatRate(p.sellingPricePaise, p.sellUnit)}</p>
            <p className="text-caption text-muted">Alert at {formatQuantity(p.lowStockThresholdBaseUnits, p.baseUnit, p.sellUnit)}</p>
          </div>
        </Card>
        {!p.isActive && <Banner tone="warn">Inactive — hidden from billing. History is kept.</Banner>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="md" onClick={() => setPriceOpen(true)}>Change price</Button>
          <Button variant="outline" size="md" icon={<PackageMinus className="size-4" aria-hidden />} onClick={() => setAdjOpen(true)}>Adjust stock</Button>
          <Button variant="outline" size="md" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditOpen(true)}>Edit details</Button>
          <Button variant={p.isActive ? "danger" : "soft"} size="md" loading={busy} onClick={() => void patch({ isActive: !p.isActive }, p.isActive ? "Marked inactive" : "Reactivated")}>
            {p.isActive ? "Mark inactive" : "Reactivate"}
          </Button>
        </div>
        <Card>
          <p className="text-body-sm font-semibold text-ink-soft">Spoken names</p>
          <p className="text-body">{p.aliases.length ? p.aliases.join(", ") : "—"}</p>
        </Card>

        <section aria-labelledby="moves" className="flex flex-col gap-2">
          <h2 id="moves" className="text-title-3 font-semibold">Stock movements</h2>
          {moves.loading && <Skeleton className="h-24 rounded-card" />}
          <ul className="flex flex-col divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface">
            {moves.data.map((m) => (
              <li key={m.movementId} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-3">
                  {m.quantityDeltaBaseUnits >= 0 ? <ArrowUpRight className="size-5 text-meadow" aria-hidden /> : <ArrowDownRight className="size-5 text-coral" aria-hidden />}
                  <div>
                    <p className="text-body-sm font-semibold">{MOVEMENT_LABEL[m.movementType] ?? m.movementType}</p>
                    <p className="text-caption text-muted">{m.reason} · {m.performedByName} · {formatDateTime(m.createdAt)}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className={`tnum text-body-sm font-bold ${m.quantityDeltaBaseUnits >= 0 ? "text-meadow-text" : "text-coral-text"}`}>
                    {m.quantityDeltaBaseUnits >= 0 ? "+" : "−"}{formatQuantity(Math.abs(m.quantityDeltaBaseUnits), p.baseUnit, p.sellUnit)}
                  </p>
                  <p className="tnum text-caption text-muted">→ {formatQuantity(m.remainingStock, p.baseUnit, p.sellUnit)}</p>
                </div>
              </li>
            ))}
            {!moves.loading && !moves.data.length && <li className="px-4 py-6 text-center text-body-sm text-muted">No movements yet.</li>}
          </ul>
        </section>
      </div>

      <PriceSheet open={priceOpen} onClose={() => setPriceOpen(false)} current={p.sellingPricePaise} unitLabel={formatRate(p.sellingPricePaise, p.sellUnit).split("/")[1]} busy={busy}
        onSave={async (paise) => { if (await patch({ sellingPricePaise: paise }, "Price updated for new bills")) setPriceOpen(false); }} />
      <EditSheet open={editOpen} onClose={() => setEditOpen(false)} product={p} unit={unit} busy={busy}
        onSave={async (body) => { if (await patch(body, "Product updated")) setEditOpen(false); }} toBase={toBase} />
      <AdjustSheet open={adjOpen} onClose={() => setAdjOpen(false)} unit={unit} toBase={toBase} productId={id} />
    </>
  );
}

function PriceSheet({ open, onClose, current, unitLabel, busy, onSave }: { open: boolean; onClose: () => void; current: number; unitLabel: string; busy: boolean; onSave: (paise: number) => void }) {
  const [value, setValue] = useState("");
  const n = Number(value);
  return (
    <Sheet open={open} onClose={onClose} title="Change selling price" footer={<Button block loading={busy} disabled={!(n > 0) || Math.round(n * 100) === current} onClick={() => onSave(Math.round(n * 100))}>Save price</Button>}>
      <div className="flex flex-col gap-3">
        <Field label={`New price (₹ per ${unitLabel})`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={String(current / 100)} />
        <p className="text-caption text-muted">Applies to new bills. Finalized bills keep the price they were billed at. Orders under review will ask you to confirm the new price.</p>
      </div>
    </Sheet>
  );
}

function EditSheet({ open, onClose, product, unit, busy, onSave, toBase }: { open: boolean; onClose: () => void; product: ProductView; unit: string; busy: boolean; onSave: (b: Record<string, unknown>) => void; toBase: (v: number) => number }) {
  const [name, setName] = useState(product.name);
  const [variant, setVariant] = useState(product.variant ?? "");
  const [aliases, setAliases] = useState(product.aliases.join(", "));
  const [threshold, setThreshold] = useState(String(product.baseUnit === "unit" ? product.lowStockThresholdBaseUnits : product.lowStockThresholdBaseUnits / 1000));
  return (
    <Sheet open={open} onClose={onClose} title="Edit details" footer={
      <Button block loading={busy} disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), variant: variant.trim() || null, aliases: aliases.split(",").map((a) => a.trim()).filter(Boolean), lowStockThresholdBaseUnits: toBase(Number(threshold) || 0) })}>Save</Button>
    }>
      <div className="flex flex-col gap-3">
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <Field label="Variant" value={variant} onChange={(e) => setVariant(e.target.value)} maxLength={30} />
        <Field label="Spoken names / aliases (comma separated)" value={aliases} onChange={(e) => setAliases(e.target.value)} />
        <Field label={`Low-stock alert at (${unit})`} inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value.replace(/[^0-9.]/g, ""))} />
      </div>
    </Sheet>
  );
}

function AdjustSheet({ open, onClose, unit, toBase, productId }: { open: boolean; onClose: () => void; unit: string; toBase: (v: number) => number; productId: string }) {
  const toast = useToast();
  const [reason, setReason] = useState<"DAMAGED" | "WASTAGE" | "MISSING" | "RETURNED" | "CORRECTION">("DAMAGED");
  const [direction, setDirection] = useState<"add" | "remove">("remove");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newId());
  const n = Number(qty);
  async function save() {
    setBusy(true);
    try {
      const base = toBase(n);
      const delta = reason === "CORRECTION" ? (direction === "add" ? base : -base) : base;
      await api("/api/inventory/adjust", { body: { productId, reason, deltaBaseUnits: delta, note: note.trim() || undefined, idempotencyKey: key } });
      toast.show("Stock adjusted", "success");
      setQty("");
      setNote("");
      setKey(newId());
      onClose();
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Adjust stock" footer={<Button block loading={busy} disabled={!(n > 0)} onClick={() => void save()}>Confirm adjustment</Button>}>
      <div className="flex flex-col gap-3">
        <SelectField label="Reason" value={reason} onChange={(e) => setReason(e.target.value as "DAMAGED")}>
          <option value="DAMAGED">Damaged (remove)</option>
          <option value="WASTAGE">Wastage (remove)</option>
          <option value="MISSING">Missing inventory (remove)</option>
          <option value="RETURNED">Returned goods (add)</option>
          <option value="CORRECTION">Manual correction</option>
        </SelectField>
        {reason === "CORRECTION" && (
          <Segmented label="Direction" value={direction} onChange={setDirection} options={[{ value: "add", label: "Add" }, { value: "remove", label: "Remove" }]} />
        )}
        <Field label={`Quantity (${unit})`} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, ""))} />
        <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        <p className="text-caption text-muted">Recorded in the stock ledger with your name. Stock can never go below zero.</p>
      </div>
    </Sheet>
  );
}
