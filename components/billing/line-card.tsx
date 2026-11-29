"use client";
import { useState } from "react";
import { AlertTriangle, Check, IndianRupee, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import type { OrderAction } from "@/lib/domain/order-actions";
import type { OrderLine } from "@/lib/domain/types";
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
  mode: "draft" | "review" | "readonly";
  role: "OWNER" | "HELPER";
  busy?: boolean;
  extras?: LineExtras;
  onAction: (actions: OrderAction[]) => void;
}

export function LineCard({ line, mode, role, busy, extras, onAction }: Props) {
  const [qtyOpen, setQtyOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  const editable = mode !== "readonly";
  const name = line.productName ? (line.variant ? `${line.productName} · ${line.variant}` : line.productName) : line.query;
  const resolved = Boolean(line.productId) && !line.unresolved;
  const packaged = line.baseUnit === "unit";
  const amount =
    extras?.amountPaise ??
    (resolved && line.catalogRatePaise !== null && line.unitsPerSellUnit ? lineAmountPaise(line.quantityBaseUnits, line.catalogRatePaise, line.unitsPerSellUnit) : null);
  const ov = line.override;
  const ovPending = ov && (ov.status === "PENDING" || (ov.status === "APPROVED" && ov.lineRev !== line.lineRev));

  return (
    <li
      className={cx(
        "rounded-[20px] border bg-surface p-4 shadow-xs",
        line.unresolved || ovPending || (line.unusualQuantity && !line.unusualQuantity.acknowledged) || extras?.stock?.shortage ? "border-sun/60" : "border-hairline",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-headline font-semibold leading-snug">{name}</p>
          <p className="text-body-sm text-muted">
            {resolved ? (
              <>
                {formatQuantity(line.quantityBaseUnits, line.baseUnit, line.sellUnit)}
                {line.catalogRatePaise !== null && <> · {formatRate(extras?.ratePaise ?? line.catalogRatePaise, line.sellUnit)}</>}
              </>
            ) : line.spokenQuantity ? (
              `Heard: ${line.spokenQuantity} ${line.spokenUnit ?? ""}`.trim()
            ) : (
              "Quantity needed"
            )}
            {line.productId && line.query && line.query.toLowerCase() !== (line.productName ?? "").toLowerCase() && <span className="text-faint"> · said “{line.query}”</span>}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {amount !== null && resolved ? <Money paise={amount} className="text-headline font-bold" /> : <span className="text-body-sm text-faint">—</span>}
          {extras?.ratePaise !== undefined && extras.ratePaise !== null && extras.currentCatalogRatePaise !== undefined && extras.ratePaise !== extras.currentCatalogRatePaise && (
            <Tag tone="info">Approved rate</Tag>
          )}
        </div>
      </div>

      {/* Warnings & resolution */}
      <div className="mt-2 flex flex-col gap-2">
        {line.unresolved && (
          <div className="rounded-md bg-sun-soft p-3">
            <p className="flex items-center gap-1 text-body-sm font-semibold text-sun-text">
              <AlertTriangle className="size-4" aria-hidden />
              {line.unresolved.reason === "MULTIPLE_VARIANTS"
                ? "Which one?"
                : line.unresolved.reason === "UNKNOWN_PRODUCT"
                  ? "Not in the catalog"
                  : line.unresolved.reason === "UNIT_INCOMPATIBLE"
                    ? "Size or unit doesn't match — pick the right one"
                    : "Enter the quantity"}
            </p>
            {line.unresolved.candidates.length > 0 && editable && (
              <div className="mt-2 flex flex-wrap gap-2">
                {line.unresolved.candidates.map((c) => (
                  <button
                    key={c.productId}
                    disabled={busy}
                    onClick={() => onAction([{ type: "resolve_clarification", lineId: line.lineId, productId: c.productId }])}
                    className="min-h-10 rounded-full border border-sky-500/40 bg-surface px-3 text-body-sm font-semibold text-sky-800 active:scale-[0.97] disabled:opacity-50"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
            {line.unresolved.reason === "UNKNOWN_PRODUCT" && <p className="mt-1 text-caption text-sun-text">Remove it, or the owner can add the product to the catalog. It can&apos;t be billed until matched.</p>}
          </div>
        )}
        {line.unusualQuantity && !line.unusualQuantity.acknowledged && (
          <div className="flex items-center justify-between gap-2 rounded-md bg-sun-soft p-3">
            <p className="text-body-sm font-semibold text-sun-text">Unusual quantity — please confirm</p>
            {editable && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction([{ type: "ack_unusual_quantity", lineId: line.lineId }])}>
                Confirm
              </Button>
            )}
          </div>
        )}
        {line.unusualQuantity?.acknowledged && <Tag tone="neutral" icon={<Check className="size-3" />}>Quantity confirmed</Tag>}
        {ov && (
          <div className={cx("rounded-md p-3", ovPending ? "bg-sun-soft" : ov.status === "APPROVED" ? "bg-meadow-soft" : "bg-surface-soft")}>
            <p className="text-body-sm font-semibold text-ink">
              {ov.kind === "LINE_TOTAL" && ov.spokenAmountPaise ? `Proposed total ${formatPaise(ov.spokenAmountPaise)}` : `Proposed ${formatRate(ov.proposedRatePaise, line.sellUnit)}`}
              <span className="font-normal text-muted"> vs catalog {line.catalogRatePaise !== null ? formatRate(extras?.currentCatalogRatePaise ?? line.catalogRatePaise, line.sellUnit) : "—"}</span>
            </p>
            <p className="text-caption text-muted">
              {ovPending ? "Waiting for owner approval — catalog price is used until approved" : ov.status === "APPROVED" ? "Approved for this bill only" : "Rejected — catalog price used"}
            </p>
            {mode === "review" && role === "OWNER" && ovPending && (
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="primary" disabled={busy} onClick={() => onAction([{ type: "approve_override", lineId: line.lineId }])}>
                  Approve
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction([{ type: "reject_override", lineId: line.lineId }])}>
                  Use catalog price
                </Button>
              </div>
            )}
          </div>
        )}
        {extras?.stalePrice && (
          <Tag tone="warn" icon={<AlertTriangle className="size-3" />}>
            Catalog price changed {formatPaise(extras.stalePrice.fromPaise)} → {formatPaise(extras.stalePrice.toPaise)}
          </Tag>
        )}
        {extras?.stock?.shortage && (
          <Tag tone="error" icon={<AlertTriangle className="size-3" />}>
            Only {formatQuantity(extras.stock.available, line.baseUnit, line.sellUnit)} in stock
          </Tag>
        )}
        {extras?.stock && !extras.stock.shortage && extras.stock.low && <Tag tone="warn">Stock will be low after this sale</Tag>}
        {extras?.inactive && <Tag tone="error">Product is inactive</Tag>}
      </div>

      {editable && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {resolved && packaged && (
              <>
                <IconButton
                  label={`Decrease ${name}`}
                  disabled={busy}
                  onClick={() =>
                    onAction([
                      line.quantityBaseUnits <= 1
                        ? { type: "remove_item", lineId: line.lineId }
                        : { type: "update_quantity", lineId: line.lineId, quantity: line.quantityBaseUnits - 1, unit: null, mode: "SET" },
                    ])
                  }
                >
                  <Minus className="size-4" />
                </IconButton>
                <span className="tnum min-w-8 text-center text-headline font-semibold" aria-live="polite">
                  {line.quantityBaseUnits}
                </span>
                <IconButton label={`Increase ${name}`} disabled={busy} onClick={() => onAction([{ type: "update_quantity", lineId: line.lineId, quantity: 1, unit: null, mode: "INCREMENT" }])}>
                  <Plus className="size-4" />
                </IconButton>
              </>
            )}
            {(!packaged || !resolved) && line.productId && (
              <Button size="sm" variant="outline" icon={<Pencil className="size-4" aria-hidden />} disabled={busy} onClick={() => setQtyOpen(true)}>
                Quantity
              </Button>
            )}
            {resolved && (
              <Button size="sm" variant="ghost" icon={<IndianRupee className="size-4" aria-hidden />} disabled={busy} onClick={() => setRateOpen(true)}>
                {mode === "review" && role === "OWNER" ? "Rate" : "Price differs?"}
              </Button>
            )}
          </div>
          <IconButton label={`Remove ${name}`} disabled={busy} onClick={() => onAction([{ type: "remove_item", lineId: line.lineId }])}>
            <Trash2 className="size-4 text-coral-text" />
          </IconButton>
        </div>
      )}

      {qtyOpen && (
        <QuantitySheet
          line={line}
          onClose={() => setQtyOpen(false)}
          onSave={(quantity, unit) => {
            setQtyOpen(false);
            onAction([{ type: "update_quantity", lineId: line.lineId, quantity, unit, mode: "SET" }]);
          }}
        />
      )}
      {rateOpen && (
        <RateSheet
          line={line}
          ownerSets={mode === "review" && role === "OWNER"}
          onClose={() => setRateOpen(false)}
          onSave={(ratePaise) => {
            setRateOpen(false);
            onAction([
              mode === "review" && role === "OWNER"
                ? { type: "set_rate", lineId: line.lineId, rate_paise: ratePaise }
                : { type: "propose_rate", lineId: line.lineId, rate_paise: ratePaise, kind: "UNIT_RATE" },
            ]);
          }}
        />
      )}
    </li>
  );
}

function QuantitySheet({ line, onClose, onSave }: { line: OrderLine; onClose: () => void; onSave: (q: number, unit: "g" | "kg" | "ml" | "l" | null) => void }) {
  const weight = line.baseUnit === "g";
  const volume = line.baseUnit === "ml";
  const [unit, setUnit] = useState<"g" | "kg" | "ml" | "l" | null>(weight ? "kg" : volume ? "l" : null);
  const [value, setValue] = useState(() => {
    if (!line.quantityBaseUnits) return "";
    return weight || volume ? String(line.quantityBaseUnits / 1000) : String(line.quantityBaseUnits);
  });
  const presets = weight
    ? [
        { label: "250 g", q: 250, u: "g" as const },
        { label: "500 g", q: 500, u: "g" as const },
        { label: "1 kg", q: 1, u: "kg" as const },
        { label: "2 kg", q: 2, u: "kg" as const },
      ]
    : volume
      ? [
          { label: "500 ml", q: 500, u: "ml" as const },
          { label: "1 L", q: 1, u: "l" as const },
        ]
      : [];
  const num = Number(value);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Quantity"
      footer={
        <Button block disabled={!Number.isFinite(num) || num <= 0} onClick={() => onSave(num, unit)}>
          Save quantity
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {presets.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <button key={p.label} onClick={() => onSave(p.q, p.u)} className="h-11 rounded-full bg-sky-50 px-4 text-body-sm font-semibold text-sky-800 active:scale-[0.97]">
                {p.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <Field label="Amount" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ""))} className="flex-1" />
          {(weight || volume) && (
            <select aria-label="Unit" value={unit ?? ""} onChange={(e) => setUnit(e.target.value as "g")} className="h-[52px] rounded-md border border-control bg-surface px-3 text-body">
              {weight ? (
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
          )}
        </div>
      </div>
    </Sheet>
  );
}

function RateSheet({ line, ownerSets, onClose, onSave }: { line: OrderLine; ownerSets: boolean; onClose: () => void; onSave: (ratePaise: number) => void }) {
  const [value, setValue] = useState("");
  const rupees = Number(value);
  const valid = Number.isFinite(rupees) && rupees > 0 && rupees < 100_000;
  return (
    <Sheet
      open
      onClose={onClose}
      title={ownerSets ? "Set rate for this bill" : "Propose a different price"}
      footer={
        <Button block disabled={!valid} onClick={() => onSave(Math.round(rupees * 100))}>
          {ownerSets ? "Set rate" : "Send proposal to owner"}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-body-sm text-ink-soft">
          Catalog price: <b>{line.catalogRatePaise !== null ? formatRate(line.catalogRatePaise, line.sellUnit) : "—"}</b>.{" "}
          {ownerSets ? "This changes the price for this bill only. Change the catalog price from Inventory." : "The catalog price stays until the owner approves your price for this bill."}
        </p>
        <Field
          label={`Rate in ₹ per ${line.sellUnit ? SELL_UNIT_LABEL[line.sellUnit] : "unit"}`}
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/[^0-9.]/g, ""))}
          autoFocus
        />
      </div>
    </Sheet>
  );
}
