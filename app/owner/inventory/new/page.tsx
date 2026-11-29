"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { Banner, Button, Card, Field, Segmented, SelectField } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";

const CATEGORIES = ["Loose groceries", "Rice and grains", "Pulses", "Flour", "Snacks", "Beverages", "Dairy", "Biscuits", "Bakery", "Cooking oil", "Household", "Other"];
type Kind = "weight" | "volume" | "packaged";

export default function NewProduct() {
  const router = useRouter();
  const toast = useToast();
  const session = useSession();
  const [kind, setKind] = useState<Kind>("packaged");
  const [name, setName] = useState("");
  const [variant, setVariant] = useState("");
  const [category, setCategory] = useState("Snacks");
  const [sellUnit, setSellUnit] = useState<"packet" | "bottle" | "piece">("packet");
  const [packValue, setPackValue] = useState("");
  const [packUnit, setPackUnit] = useState<"g" | "ml">("g");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [threshold, setThreshold] = useState("");
  const [aliases, setAliases] = useState("");
  const [taxMode, setTaxMode] = useState<"NONE" | "INCLUSIVE" | "EXCLUSIVE">("NONE");
  const [taxRate, setTaxRate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toBase = (v: string) => (kind === "packaged" ? Math.round(Number(v) || 0) : Math.round((Number(v) || 0) * 1000));
  const unitLabel = kind === "weight" ? "kg" : kind === "volume" ? "L" : sellUnit;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ productId: string }>("/api/products", {
        body: {
          name: name.trim(),
          variant: variant.trim() || null,
          category,
          aliases: aliases.split(",").map((a) => a.trim()).filter(Boolean),
          baseUnit: kind === "weight" ? "g" : kind === "volume" ? "ml" : "unit",
          sellUnit: kind === "weight" ? "kg" : kind === "volume" ? "l" : sellUnit,
          packSize: kind === "packaged" && Number(packValue) > 0 ? { value: Number(packValue), unit: packUnit } : null,
          sellingPricePaise: Math.round(Number(price) * 100),
          openingStockBaseUnits: toBase(stock),
          lowStockThresholdBaseUnits: toBase(threshold),
          taxConfiguration: { mode: taxMode, rateBasisPoints: taxMode === "NONE" ? 0 : Math.round((Number(taxRate) || 0) * 100) },
        },
      });
      toast.show("Product added", "success");
      router.replace(`/owner/inventory/${res.productId}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader back="/owner/inventory" title="Add product" />
      <form onSubmit={submit} className="flex flex-col gap-4 px-5">
        <Card className="flex flex-col gap-4">
          <Segmented label="How is it sold?" value={kind} onChange={setKind} options={[{ value: "packaged", label: "Packaged" }, { value: "weight", label: "By weight" }, { value: "volume", label: "By volume" }]} />
          <Field label="Product name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required placeholder="e.g. Maggi Masala Noodles" />
          <Field label="Variant (optional)" value={variant} onChange={(e) => setVariant(e.target.value)} maxLength={30} placeholder="e.g. 70 g" />
          <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          {kind === "packaged" && (
            <>
              <SelectField label="Sold as" value={sellUnit} onChange={(e) => setSellUnit(e.target.value as "packet")}>
                <option value="packet">Packet</option>
                <option value="bottle">Bottle</option>
                <option value="piece">Piece</option>
              </SelectField>
              <div className="flex items-end gap-2">
                <Field label="Pack size (optional)" inputMode="decimal" value={packValue} onChange={(e) => setPackValue(e.target.value.replace(/[^0-9.]/g, ""))} className="flex-1" />
                <select aria-label="Pack size unit" value={packUnit} onChange={(e) => setPackUnit(e.target.value as "g")} className="h-[52px] rounded-md border border-control bg-surface px-3 text-body">
                  <option value="g">g</option>
                  <option value="ml">ml</option>
                </select>
              </div>
            </>
          )}
          <Field label={`Selling price (₹ per ${unitLabel})`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))} required />
          <Field label={`Opening stock (${unitLabel === sellUnit ? "units" : unitLabel})`} inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value.replace(/[^0-9.]/g, ""))} hint="Recorded as an opening-stock movement" />
          <Field label={`Low-stock alert at (${unitLabel === sellUnit ? "units" : unitLabel})`} inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value.replace(/[^0-9.]/g, ""))} />
          <Field label="Spoken names / aliases (comma separated)" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="e.g. maggi, मैगी" hint="Helps voice matching in Hindi and Hinglish" />
        </Card>
        <Card className="flex flex-col gap-3">
          <p className="text-body-sm font-semibold">Tax (optional{session.me?.store?.taxEnabled ? "" : " — tax is off for this store in Settings"})</p>
          <Segmented label="Tax mode" value={taxMode} onChange={setTaxMode} options={[{ value: "NONE", label: "No tax" }, { value: "INCLUSIVE", label: "Included" }, { value: "EXCLUSIVE", label: "Added" }]} />
          {taxMode !== "NONE" && <Field label="Tax rate (%)" inputMode="decimal" value={taxRate} onChange={(e) => setTaxRate(e.target.value.replace(/[^0-9.]/g, ""))} hint="Set the rate that applies to this product. BoloCart doesn't decide tax classifications." />}
        </Card>
        {error && <Banner tone="error">{error}</Banner>}
        <Button type="submit" loading={busy} disabled={!name.trim() || !(Number(price) > 0)}>
          Save product
        </Button>
      </form>
    </>
  );
}
