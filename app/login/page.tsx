"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { FlaskConical } from "lucide-react";
import { AuthLayout } from "@/components/auth-layout";
import { GoogleSignInButton } from "@/components/google-sign-in";
import { useConfig, useSession } from "@/components/providers";
import { Banner, Button, Field } from "@/components/ui";
import { clientAuth } from "@/lib/client/firebase";

const DEMO_ACCOUNTS = [
  { label: "Owner · Ramesh", email: "owner@bolocart.demo", main: true },
  { label: "Helper · Rahul", email: "helper1@bolocart.demo" },
  { label: "Helper · Amit", email: "helper2@bolocart.demo" },
  { label: "New helper · Priya (not joined yet)", email: "newhelper@bolocart.demo" },
];

export default function LoginPage() {
  const cfg = useConfig();
  const session = useSession();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Live mode is Google-only (the Firebase project has Email/Password off); demo keeps the emulator test accounts.
  const emailSignIn = cfg.mode === "demo";

  useEffect(() => {
    if (session.status === "ready" || session.status === "needs-store" || session.status === "revoked") router.replace("/");
  }, [session.status, router]);

  async function signIn(e?: FormEvent, override?: { email: string; password: string }) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(clientAuth(), override?.email ?? email.trim(), override?.password ?? password);
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(
        code.includes("network")
          ? "Can't reach the sign-in service. Check your connection."
          : code.includes("too-many")
            ? "Too many attempts. Wait a moment and try again."
            : "Email or password is incorrect.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to bill orders and manage your kirana store.">
      {cfg.mode === "demo" && (
        <section aria-labelledby="demo-accounts" className="mb-5 border-b border-hairline pb-5">
          <h2 id="demo-accounts" className="flex items-center gap-1.5 text-body-sm font-semibold text-sun-text">
            <FlaskConical className="size-4" aria-hidden /> Demo shop, made-up data
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-2">
            {DEMO_ACCOUNTS.map((a) => (
              <Button key={a.email} variant={a.main ? "primary" : "outline"} block disabled={busy} onClick={() => void signIn(undefined, { email: a.email, password: "demo1234" })}>
                Use {a.label}
              </Button>
            ))}
          </div>
        </section>
      )}
      <div className={emailSignIn ? "mb-4" : undefined}>
        <GoogleSignInButton disabled={busy} divider={emailSignIn} />
      </div>
      {!emailSignIn && <p className="mt-4 text-center text-body-sm text-muted">New here? Continue with Google, then create your store or join with your owner&rsquo;s code.</p>}
      {emailSignIn && <form onSubmit={signIn} className="flex flex-col gap-4" noValidate>
        <Field label="Email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <Banner tone="error">{error}</Banner>}
        <Button type="submit" variant="night" loading={busy} block disabled={!email || !password}>
          Sign in
        </Button>
        <p className="text-center text-body-sm text-muted">
          New to BoloCart?{" "}
          <Link className="inline-flex min-h-11 items-center font-semibold text-action" href="/register">
            Create an account
          </Link>
        </p>
      </form>}
    </AuthLayout>
  );
}
