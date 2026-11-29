"use client";
import { useEffect, useState } from "react";
import { LogOut, Mic } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useConfig, useSession, useToast } from "@/components/providers";
import { Button, Card, Field, SelectField } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";

interface Usage {
  voiceSessions?: number;
  voiceCommands?: number;
  voiceFailures?: number;
  voiceSecondsEstimated?: number;
  billsFinalized?: number;
}

export default function OwnerSettings() {
  const session = useSession();
  const cfg = useConfig();
  const toast = useToast();
  const store = session.me?.store;
  const [name, setName] = useState(store?.name ?? "");
  const [address, setAddress] = useState(store?.address ?? "");
  const [contact, setContact] = useState(store?.contactNumber ?? "");
  const [gstin, setGstin] = useState(store?.gstin ?? "");
  const [language, setLanguage] = useState(store?.preferredLanguage ?? "hinglish");
  const [taxEnabled, setTaxEnabled] = useState(Boolean(store?.taxEnabled));
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    api<Usage>("/api/stores/usage").then(setUsage).catch(() => setUsage(null));
  }, []);

  async function save() {
    setBusy(true);
    try {
      await api("/api/stores", { method: "PATCH", body: { name: name.trim(), address: address.trim() || null, contactNumber: contact.trim() || null, gstin: gstin.trim() || null, preferredLanguage: language, taxEnabled } });
      await session.refresh();
      toast.show("Store settings saved", "success");
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader back="/owner" title="Settings" eyebrow={session.user?.email ?? undefined} />
      <div className="flex flex-col gap-4 px-5">
        <Card className="flex flex-col gap-4">
          <p className="text-headline font-semibold">Store details</p>
          <Field label="Store name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <Field label="Address (on receipts)" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={160} />
          <Field label="Contact number (on receipts)" type="tel" inputMode="tel" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={16} />
          <SelectField label="Preferred language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="hinglish">Hinglish</option>
            <option value="hi">हिंदी (Hindi)</option>
            <option value="en">English</option>
          </SelectField>
        </Card>
        <Card className="flex flex-col gap-3">
          <p className="text-headline font-semibold">Tax</p>
          <label className="tappable flex items-center justify-between gap-3">
            <span className="text-body-sm text-ink-soft">Apply per-product tax settings on bills</span>
            <input type="checkbox" role="switch" checked={taxEnabled} onChange={(e) => setTaxEnabled(e.target.checked)} className="size-6 accent-[#0A78D1]" />
          </label>
          <Field label="GSTIN (optional, printed on receipts)" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={20} />
          <p className="text-caption text-muted">Each product carries its own tax mode and rate (no tax, included or added). BoloCart never applies a blanket GST rate, and receipts are retail receipts, not GST-compliant invoices.</p>
        </Card>
        <Button loading={busy} onClick={() => void save()} disabled={!name.trim()}>Save settings</Button>

        <Card className="flex flex-col gap-2">
          <p className="flex items-center gap-2 text-headline font-semibold"><Mic className="size-5" aria-hidden /> Voice usage today</p>
          <p className="text-body-sm text-muted">Provider: {cfg.voice.provider === "bolna" ? "Bolna live AI voice" : "Demo voice (browser speech + rule-based parser)"} · max {cfg.voice.maxSessionSeconds}s per session</p>
          {usage ? (
            <dl className="grid grid-cols-2 gap-2 text-body-sm">
              <dt className="text-muted">Voice sessions</dt><dd className="tnum text-right font-semibold">{usage.voiceSessions ?? 0}</dd>
              <dt className="text-muted">Commands processed</dt><dd className="tnum text-right font-semibold">{usage.voiceCommands ?? 0}</dd>
              <dt className="text-muted">Failed commands</dt><dd className="tnum text-right font-semibold">{usage.voiceFailures ?? 0}</dd>
              <dt className="text-muted">Live voice seconds (est.)</dt><dd className="tnum text-right font-semibold">{usage.voiceSecondsEstimated ?? 0}</dd>
              <dt className="text-muted">Bills finalized</dt><dd className="tnum text-right font-semibold">{usage.billsFinalized ?? 0}</dd>
            </dl>
          ) : (
            <p className="text-body-sm text-muted">No usage recorded yet today.</p>
          )}
        </Card>
        <Button variant="outline" icon={<LogOut className="size-4" aria-hidden />} onClick={() => void session.signOut()}>Sign out</Button>
      </div>
    </>
  );
}
