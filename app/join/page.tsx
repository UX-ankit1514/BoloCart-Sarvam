"use client";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Store } from "lucide-react";
import { AuthLayout } from "@/components/auth-layout";
import { Splash, useSession } from "@/components/providers";
import { Banner, Button, Field } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";

function Join() {
  const session = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const [code, setCode] = useState(params.get("code") ?? "");
  const [nameInput, setName] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ storeName: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (session.status === "signed-out") router.replace(`/login`);
    if (session.status === "ready") router.replace(session.role === "OWNER" ? "/owner" : "/helper");
  }, [session.status, session.role, router]);
  const name = nameInput ?? session.user?.displayName ?? "";

  if (session.status === "loading" || session.status === "signed-out") return <Splash />;

  async function check(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setPreview(await api<{ storeName: string }>("/api/team/join/preview", { body: { code } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/team/join", { body: { code, displayName: name.trim() || undefined } });
      await session.refresh();
      router.replace("/helper");
    } catch (err) {
      setError(errorMessage(err));
      setPreview(null);
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Join a store" subtitle="Enter the 6-character code from the store owner.">
      {preview ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3 rounded-md bg-sky-50 p-4">
            <div className="flex size-11 items-center justify-center rounded-full bg-sky-100 text-sky-800">
              <Store className="size-5" aria-hidden />
            </div>
            <div>
              <p className="text-caption text-muted">You&apos;re joining as a helper</p>
              <p className="text-headline font-semibold">{preview.storeName}</p>
            </div>
          </div>
          <Field label="Your name (shown to the owner)" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          {error && <Banner tone="error">{error}</Banner>}
          <Button onClick={() => void join()} loading={busy} block>
            Join store
          </Button>
          <Button variant="ghost" onClick={() => setPreview(null)}>
            Use a different code
          </Button>
        </div>
      ) : (
        <form onSubmit={check} className="flex flex-col gap-4">
          <Field
            label="Invitation code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            maxLength={12}
            placeholder="e.g. KRN842"
            className="[&_input]:text-center [&_input]:text-title-3 [&_input]:font-semibold [&_input]:tracking-[0.2em]"
          />
          {error && <Banner tone="error">{error}</Banner>}
          <Button type="submit" loading={busy} block disabled={code.trim().length < 4}>
            Continue
          </Button>
          <Button type="button" variant="ghost" onClick={() => router.push("/onboarding")}>
            Back
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export default function JoinPage() {
  return (
    <Suspense fallback={<Splash />}>
      <Join />
    </Suspense>
  );
}
