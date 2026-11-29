"use client";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { KeyRound, Store } from "lucide-react";
import { AuthLayout } from "@/components/auth-layout";
import { Splash, useSession } from "@/components/providers";
import { Banner, Button, Field, LinkButton, SelectField } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";

function Onboarding() {
  const session = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const revoked = params.get("revoked") === "1" || session.status === "revoked";
  const [mode, setMode] = useState<"choose" | "create">("choose");
  const [storeName, setStoreName] = useState("");
  const [ownerNameInput, setOwnerName] = useState<string | null>(null);
  const [language, setLanguage] = useState("hinglish");
  const [address, setAddress] = useState("");
  const [sample, setSample] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (session.status === "signed-out") router.replace("/login");
    if (session.status === "ready") router.replace(session.role === "OWNER" ? "/owner" : "/helper");
  }, [session.status, session.role, router]);

  const ownerName = ownerNameInput ?? session.user?.displayName ?? "";

  if (session.status === "loading" || session.status === "signed-out") return <Splash />;

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/stores", {
        body: { storeName: storeName.trim(), ownerName: ownerName.trim(), preferredLanguage: language, address: address.trim() || null, sampleCatalog: sample },
      });
      await session.refresh();
      router.replace("/owner");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (mode === "create") {
    return (
      <AuthLayout title="Set up your store" subtitle="You'll be the owner. You can add helpers and products next.">
        <form onSubmit={create} className="flex flex-col gap-4">
          <Field label="Store name" value={storeName} onChange={(e) => setStoreName(e.target.value)} maxLength={60} required />
          <Field label="Your name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} maxLength={40} required />
          <SelectField label="Preferred language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="hinglish">Hinglish</option>
            <option value="hi">हिंदी (Hindi)</option>
            <option value="en">English</option>
          </SelectField>
          <Field label="Store address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={160} />
          <p className="text-caption text-muted">Currency INR · Time zone Asia/Kolkata</p>
          <label className="tappable flex items-start gap-3 rounded-md bg-surface-soft p-3 text-body-sm">
            <input type="checkbox" className="mt-0.5 size-5 accent-[#0A78D1]" checked={sample} onChange={(e) => setSample(e.target.checked)} />
            <span>
              <b className="text-ink">Start with a sample kirana catalog</b>
              <br />
              <span className="text-muted">29 common products with illustrative prices and opening stock. Edit or deactivate any of them later.</span>
            </span>
          </label>
          {error && <Banner tone="error">{error}</Banner>}
          <Button type="submit" loading={busy} block disabled={!storeName.trim() || !ownerName.trim()}>
            Create store
          </Button>
          <Button type="button" variant="ghost" onClick={() => setMode("choose")}>
            Back
          </Button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={revoked ? "Access removed" : "Get started"} subtitle={revoked ? "The owner removed your access to the store. You can join again with a new invitation code." : "Create your own store, or join one with the code your owner shared."}>
      <div className="flex flex-col gap-3">
        {revoked && <Banner tone="warn">Local data for that store was cleared from this device.</Banner>}
        {!revoked && (
          <Button icon={<Store className="size-5" aria-hidden />} block onClick={() => setMode("create")}>
            Create a store
          </Button>
        )}
        <LinkButton href="/join" variant="outline" icon={<KeyRound className="size-5" aria-hidden />} block>
          Join with an invitation code
        </LinkButton>
        <Button variant="ghost" onClick={() => void session.signOut()}>
          Sign out
        </Button>
      </div>
    </AuthLayout>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<Splash />}>
      <Onboarding />
    </Suspense>
  );
}
