"use client";
// One product on a draft, bill or delivery. Name and amount share the first line, pack and quantity
// the second, so the eye can run straight down the right-hand edge.
import { useState } from "react";
import { AlertTriangle, Check, IndianRupee, Minus, MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { OrderAction } from "@/lib/domain/order-actions";
import type { BaseUnit, OrderLine, SpokenUnit } from "@/lib/domain/types";
import { formatQuantity, formatRate, SELL_UNIT_LABEL } from "@/lib/domain/units";
import { lineAmountPaise } from "@/lib/domain/pricing";
import { formatPaise } from "@/lib/domain/money";
import { Button, cx, Field, IconButton, Money, Sheet, Tag } from "@/components/ui";

export interface LineExtras {
  /** Review mode: server-computed rate and amount for this line. */
  ratePaise?: number | null;
  amountPaise?: number | null;
  currentCatalogRatePaise?: number | null;
  stalePrice?: { fromPaise: number; toPaise: number } | null;
  stock?: { available: number; requested: number; shortage: boolean; low: boolean } | null;
  inactive?: boolean;
}

interface Props {
  line: OrderLine;
  /** "practice" is a draft without the menu that proposes a price to the owner. */
  mode: "draft" | "review" | "readonly" | "stock" | "practice";
  role: "OWNER" | "HELPER";
  busy?: boolean;
  extras?: LineExtras;
  /** Short note on what just happened to this line, e.g. "2 → 1". */
  changed?: string;
  onAction: (actions: OrderAction[]) => void;
  /** Opens the catalog to match this line by hand. */
  onFind?: () => void;
}

const PRESETS: Partial<Record<BaseUnit, { label: string; q: number; u: SpokenUnit }[]>> = {
  g: [{ label: "250 g", q: 250, u: "g" }, { label: "500 g", q: 500, u: "g" }, { label: "1 kg", q: 1, u: "kg" }, { label: "2 kg", q: 2, u: "kg" }],
  ml: [{ label: "500 ml", q: 500, u: "ml" }, { label: "1 L", q: 1, u: "l" }],
};

const heardAmount = (n: number, unit: SpokenUnit | null) => (!unit ? String(n) : unit === "packet" || unit === "bottle" || unit === "piece" ? `${n} ${unit}${n === 1 ? "" : "s"}` : `${n} ${unit === "l" ? "L" : unit}`);

export function LineList({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <ul aria-label={label} className="divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-surface shadow-sm">
      {children}
    </ul>
  );
}

export function LineRow({ line, mode, role, busy, extras, changed, onAction, onFind }: Props) {
  const [sheet, setSheet] = useState<"quantity" | "price" | "more" | null>(null);
  const editable = mode !== "readonly";
  const stock = mode === "stock";
  const families = new Set(line.unresolved?.candidates.map((c) => c.name));
  // Once only the pack is open, show the shop's name for it; otherwise show the words that were said.
  const name = line.productName ?? (families.size === 1 ? [...families][0] : null) ?? line.query;
  const full = line.variant ? `${name} ${line.variant}` : name;
  const resolved = Boolean(line.productId) && !line.unresolved;
  const packaged = line.baseUnit === "unit";
  const amount = extras?.amountPaise ?? (resolved && line.catalogRatePaise !== null && line.unitsPerSellUnit ? lineAmountPaise(line.quantityBaseUnits, line.catalogRatePaise, line.unitsPerSellUnit) : null);
  const ov = line.override;
  const ovPending = ov && (ov.status === "PENDING" || (ov.status === "APPROVED" && ov.lineRev !== line.lineRev));
  const unusual = line.unusualQuantity && !line.unusualQuantity.acknowledged;
  const quantity = formatQuantity(line.quantityBaseUnits, line.baseUnit, line.sellUnit);
  const remove = () => onAction([{ type: "remove_item", lineId: line.lineId }]);
  const setQuantity = (q: number, unit: SpokenUnit | null) => {
    setSheet(null);
    onAction([{ type: "update_quantity", lineId: line.lineId, quantity: q, unit, mode: "SET" }]);
  };

  return (
    <li id={`line-${line.lineId}`} className={cx("line-row px-4 py-3", line.unresolved || ovPending || unusual || extras?.stock?.shortage ? "bg-[#fffcf4]" : changed ? "bg-sky-50" : undefined)}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-headline font-semibold leading-snug [overflow-wrap:anywhere]" dir="auto">
          {name}
          {changed && <span className="ml-2 inline-block rounded-tag bg-sky-100 px-1.5 text-caption font-semibold leading-5 text-sky-800">{changed}</span>}
        </p>
        {!stock && (resolved && amount !== null ? <Money paise={amount} className="shrink-0 text-headline font-bold" /> : <span className="shrink-0 text-headline text-faint" aria-label="No amount yet">—</span>)}
      </div>

      <div className="mt-0.5 flex min-h-11 flex-wrap items-center justify-between gap-x-2">
        <div className="min-w-0 text-body-sm leading-snug">
          {resolved ? (
            <>
              <p className="font-semibold text-ink-soft">{packaged ? line.variant ?? "1 pc" : "Loose"}</p>
              {!stock && line.catalogRatePaise !== null && <p className="tnum text-muted">{packaged ? `${formatPaise(extras?.ratePaise ?? line.catalogRatePaise)} each` : formatRate(extras?.ratePaise ?? line.catalogRatePaise, line.sellUnit)}</p>}
            </>
          ) : (
            <p className="text-muted">{line.spokenQuantity ? `Heard ${heardAmount(line.spokenQuantity, line.spokenUnit)}` : "Quantity not said"}</p>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {editable && !stock && mode !== "practice" && resolved && (
            <IconButton label={`More for ${full}`} disabled={busy} plain className="text-muted" onClick={() => setSheet("more")}>
              <MoreHorizontal className="size-5" />
            </IconButton>
          )}
          {!editable && resolved && <span className="tnum text-body font-semibold">{quantity}</span>}
          {editable && resolved && packaged && (
            <div className="flex items-center rounded-[14px] border border-control bg-surface" role="group" aria-label={`Quantity of ${full}`}>
              <IconButton label={line.quantityBaseUnits <= 1 ? `Remove ${full}` : `Decrease ${full}`} disabled={busy} plain onClick={() => (line.quantityBaseUnits <= 1 ? remove() : setQuantity(line.quantityBaseUnits - 1, null))}>
                {line.quantityBaseUnits <= 1 ? <Trash2 className="size-4 text-coral-text" /> : <Minus className="size-4" />}
              </IconButton>
              <button type="button" disabled={busy} aria-label={`${line.quantityBaseUnits}. Type a quantity for ${full}`} onClick={() => setSheet("quantity")} className="tnum min-h-11 min-w-9 text-center text-headline font-bold">
                {stock ? `+${line.quantityBaseUnits}` : line.quantityBaseUnits}
              </button>
              <IconButton label={`Increase ${full}`} disabled={busy} plain onClick={() => onAction([{ type: "update_quantity", lineId: line.lineId, quantity: 1, unit: null, mode: "INCREMENT" }])}>
                <Plus className="size-4" />
              </IconButton>
            </div>
          )}
          {editable && resolved && !packaged && (
            <button type="button" disabled={busy} onClick={() => setSheet("quantity")} aria-label={`${quantity} of ${full}. Change quantity`} className="tnum flex min-h-11 min-w-[7.5rem] items-center justify-center gap-2 rounded-[14px] border border-control bg-surface px-3 text-headline font-bold active:scale-[0.97]">
              {stock ? `+${quantity}` : quantity}
              <Pencil className="size-3.5 text-muted" aria-hidden />
            </button>
          )}
          {editable && !resolved && (
            <IconButton label={`Remove ${full}`} disabled={busy} plain onClick={remove}>
              <Trash2 className="size-4 text-coral-text" />
            </IconButton>
          )}
        </div>
      </div>

      <div className="flex flex-col items-start gap-2 [&:not(:empty)]:mt-2">
        {line.unresolved && editable && <Question line={line} busy={busy} prices={!stock} onAction={onAction} onFind={onFind} onQuantity={() => setSheet("quantity")} />}
        {line.unresolved && !editable && <Tag tone="warn" icon={<AlertTriangle className="size-3" />}>Not matched yet</Tag>}
        {unusual && (
          <div className="flex w-full items-center justify-between gap-2 rounded-md bg-sun-soft py-1 pl-3 pr-1">
            <p className="text-body-sm font-semibold text-sun-text">Is {quantity} right?</p>
            {editable && <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction([{ type: "ack_unusual_quantity", lineId: line.lineId }])}>Yes, {quantity}</Button>}
          </div>
        )}
        {line.unusualQuantity?.acknowledged && <Tag icon={<Check className="size-3" />}>Quantity confirmed</Tag>}
        {ov && !stock && (
          <div className={cx("w-full rounded-md p-3", ovPending ? "bg-sun-soft" : ov.status === "APPROVED" ? "bg-meadow-soft" : "bg-surface-soft")}>
            <p className="tnum text-body-sm font-semibold text-ink">
              {ov.kind === "LINE_TOTAL" && ov.spokenAmountPaise ? `Proposed total ${formatPaise(ov.spokenAmountPaise)}` : `Proposed ${formatRate(ov.proposedRatePaise, line.sellUnit)}`}
              <span className="font-normal text-muted"> · catalog {line.catalogRatePaise !== null ? formatRate(extras?.currentCatalogRatePaise ?? line.catalogRatePaise, line.sellUnit) : "—"}</span>
            </p>
            <p className="text-caption text-ink-soft">{ovPending ? (role === "OWNER" ? "Catalog price is used until you approve" : "The owner decides. Catalog price is used until then") : ov.status === "APPROVED" ? "Approved for this bill only" : "Not approved. Catalog price used"}</p>
            {mode === "review" && role === "OWNER" && ovPending && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="night" disabled={busy} onClick={() => onAction([{ type: "approve_override", lineId: line.lineId }])}>Approve</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction([{ type: "reject_override", lineId: line.lineId }])}>Use catalog price</Button>
              </div>
            )}
          </div>
        )}
        {extras?.stalePrice && <Tag tone="warn" icon={<AlertTriangle className="size-3" />}>Catalog price changed {formatPaise(extras.stalePrice.fromPaise)} → {formatPaise(extras.stalePrice.toPaise)}</Tag>}
        {extras?.stock?.shortage && <Tag tone="error" icon={<AlertTriangle className="size-3" />}>Only {formatQuantity(extras.stock.available, line.baseUnit, line.sellUnit)} in stock</Tag>}
        {extras?.stock && !extras.stock.shortage && extras.stock.low && <Tag tone="warn">Stock will be low after this sale</Tag>}
        {extras?.inactive && <Tag tone="error">Product is inactive</Tag>}
      </div>

      {sheet === "quantity" && <QuantitySheet line={line} title={full} onClose={() => setSheet(null)} onSave={setQuantity} onRemove={() => { setSheet(null); remove(); }} />}
      {sheet === "price" && (
        <RateSheet
          line={line}
          ownerSets={mode === "review" && role === "OWNER"}
          onClose={() => setSheet(null)}
          onSave={(ratePaise) => {
            setSheet(null);
            onAction([mode === "review" && role === "OWNER" ? { type: "set_rate", lineId: line.lineId, rate_paise: ratePaise } : { type: "propose_rate", lineId: line.lineId, rate_paise: ratePaise, kind: "UNIT_RATE" }]);
          }}
        />
      )}
      {sheet === "more" && (
        <Sheet open onClose={() => setSheet(null)} title={full}>
          <div className="flex flex-col gap-2">
            <Button variant="outline" block icon={<Pencil className="size-4" aria-hidden />} onClick={() => setSheet("quantity")}>Change quantity</Button>
            <Button variant="outline" block icon={<IndianRupee className="size-4" aria-hidden />} onClick={() => setSheet("price")}>{mode === "review" && role === "OWNER" ? "Set rate for this bill" : "Price differs?"}</Button>
            <Button variant="danger" block icon={<Trash2 className="size-4" aria-hidden />} onClick={() => { setSheet(null); remove(); }}>Remove item</Button>
          </div>
        </Sheet>
      )}
    </li>
  );
}

/** The one thing this line still needs, answered right here by tap. The same answers work by voice. */
function Question({ line, busy, prices, onAction, onFind, onQuantity }: { line: OrderLine; busy?: boolean; prices: boolean; onAction: Props["onAction"]; onFind?: () => void; onQuantity: () => void }) {
  const u = line.unresolved!;
  const names = new Set(u.candidates.map((c) => c.name ?? c.label));
  const presets = line.baseUnit ? PRESETS[line.baseUnit] : undefined;
  return (
    <div className="flex w-full flex-col gap-2 rounded-md bg-sun-soft p-3">
      <p className="flex items-center gap-1.5 text-body-sm font-semibold text-sun-text">
        <AlertTriangle className="size-4 shrink-0" aria-hidden />
        {u.reason === "MULTIPLE_VARIANTS" ? "Which one?" : u.reason === "UNKNOWN_PRODUCT" ? "Not in the catalog" : u.reason === "UNIT_INCOMPATIBLE" ? "That size isn't sold. Which one?" : "How much?"}
      </p>
      {u.candidates.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {u.candidates.map((c) => {
            const pack = c.name ? c.variant ?? c.name : c.label.split(" · ")[0];
            return (
              <button
                key={c.productId}
                type="button"
                disabled={busy}
                aria-label={c.label}
                onClick={() => onAction([{ type: "resolve_clarification", lineId: line.lineId, productId: c.productId }])}
                className="flex min-h-14 min-w-fit flex-[1_1_40%] items-center justify-between gap-2 rounded-md border border-control bg-surface px-3 py-2 text-left transition-transform duration-150 active:scale-[0.97] disabled:opacity-50"
              >
                <span className="min-w-0">
                  <span className="block text-headline font-bold leading-tight">{pack}</span>
                  {names.size > 1 && c.variant && <span className="block text-caption text-muted">{c.name}</span>}
                </span>
                {prices && <span className="tnum shrink-0 text-headline font-semibold text-ink-soft">{formatPaise(c.sellingPricePaise)}</span>}
              </button>
            );
          })}
        </div>
      )}
      {(u.reason === "UNIT_MISSING" || u.reason === "INVALID_QUANTITY") && (
        <div className="flex flex-wrap gap-2">
          {presets?.map((p) => (
            <Button key={p.label} size="sm" variant="outline" disabled={busy} onClick={() => onAction([{ type: "update_quantity", lineId: line.lineId, quantity: p.q, unit: p.u, mode: "SET" }])}>{p.label}</Button>
          ))}
          <Button size="sm" variant="outline" disabled={busy} onClick={onQuantity}>Other</Button>
        </div>
      )}
      {onFind && u.reason !== "UNIT_MISSING" && u.reason !== "INVALID_QUANTITY" && (
        <Button size="sm" variant={u.candidates.length ? "ghost" : "outline"} className={cx("self-start", u.candidates.length > 0 && "-ml-2 px-3")} icon={<Search className="size-4" aria-hidden />} disabled={busy} onClick={onFind}>
          {u.candidates.length ? "Something else" : "Find in catalog"}
        </Button>
      )}
    </div>
  );
}

function QuantitySheet({ line, title, onClose, onSave, onRemove }: { line: OrderLine; title: string; onClose: () => void; onSave: (q: number, unit: SpokenUnit | null) => void; onRemove: () => void }) {
  const measured = line.baseUnit === "g" || line.baseUnit === "ml";
  const [unit, setUnit] = useState<SpokenUnit | null>(line.baseUnit === "g" ? "kg" : line.baseUnit === "ml" ? "l" : null);
  const [value, setValue] = useState(() => (!line.quantityBaseUnits ? "" : String(measured ? line.quantityBaseUnits / 1000 : line.quantityBaseUnits)));
  const presets = (line.baseUnit && PRESETS[line.baseUnit]) || [];
  const num = Number(value);
  const valid = Number.isFinite(num) && num > 0 && (measured || Number.isInteger(num));
  return (
    <Sheet open onClose={onClose} title={title} footer={<Button block disabled={!valid} onClick={() => onSave(num, unit)}>Save quantity</Button>}>
      <div className="flex flex-col gap-4">
        {presets.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <Button key={p.label} size="md" variant="soft" onClick={() => onSave(p.q, p.u)}>{p.label}</Button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <Field label="Quantity" inputMode={measured ? "decimal" : "numeric"} value={value} onChange={(e) => setValue(e.target.value.replace(measured ? /[^0-9.]/g : /\D/g, ""))} className="flex-1" />
          {measured && (
            <select aria-label="Unit" value={unit ?? ""} onChange={(e) => setUnit(e.target.value as SpokenUnit)} className="h-[52px] rounded-md border border-control bg-surface px-3 text-body">
              {(line.baseUnit === "g" ? ["kg", "g"] : ["l", "ml"]).map((u) => <option key={u} value={u}>{u === "l" ? "L" : u}</option>)}
            </select>
          )}
        </div>
        <Button variant="ghost" size="md" className="self-start px-2 text-coral-text" icon={<Trash2 className="size-4" aria-hidden />} onClick={onRemove}>Remove item</Button>
      </div>
    </Sheet>
  );
}

function RateSheet({ line, ownerSets, onClose, onSave }: { line: OrderLine; ownerSets: boolean; onClose: () => void; onSave: (ratePaise: number) => void }) {
  const [value, setValue] = useState("");
  const rupees = Number(value);
  const valid = Number.isFinite(rupees) && rupees > 0 && rupees < 100_000;
  return (
    <Sheet open onClose={onClose} title={ownerSets ? "Set rate for this bill" : "Propose a different price"} footer={<Button block disabled={!valid} onClick={() => onSave(Math.round(rupees * 100))}>{ownerSets ? "Set rate" : "Propose to owner"}</Button>}>
      <div className="flex flex-col gap-3">
        <p className="text-body-sm text-ink-soft">
          Catalog price: <b>{line.catalogRatePaise !== null ? formatRate(line.catalogRatePaise, line.sellUnit) : "—"}</b>. {ownerSets ? "This changes the price for this bill only. Change the catalog price in Inventory." : "The catalog price stays until the owner approves yours for this bill."}
        </p>
        <Field label={`Rate in ₹ per ${line.sellUnit ? SELL_UNIT_LABEL[line.sellUnit] : "unit"}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ""))} autoFocus />
      </div>
    </Sheet>
  );
}
