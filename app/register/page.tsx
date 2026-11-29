"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createUserWithEmailAndPassword, updateProfile } from "firebase/auth";
import { AuthLayout } from "@/components/auth-layout";
import { GoogleSignInButton } from "@/components/google-sign-in";
import { useConfig, useSession } from "@/components/providers";
import { Banner, Button, Field } from "@/components/ui";
import { clientAuth } from "@/lib/client/firebase";

export default function RegisterPage() {
  const session = useSession();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Live mode is Google-only; demo keeps email/password for the emulator test accounts.
  const emailSignIn = useConfig().mode === "demo";

  useEffect(() => {
    if (session.status === "ready") router.replace("/");
    if (session.status === "needs-store" && !busy) router.replace("/onboarding");
  }, [session.status, router, busy]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    setBusy(true);
    setError(null);
    try {
      const cred = await createUserWithEmailAndPassword(clientAuth(), email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await cred.user.getIdToken(true);
      router.replace("/onboarding");
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(code.includes("email-already") ? "An account with this email already exists. Sign in instead." : code.includes("invalid-email") ? "Enter a valid email address." : "Could not create the account. Try again.");
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Create your account" subtitle="Owners create a store. Helpers join with an invitation code.">
      <div className={emailSignIn ? "mb-4" : undefined}>
        <GoogleSignInButton disabled={busy} divider={emailSignIn} />
      </div>
      {emailSignIn && <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
        <Field label="Email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field label="Password" type="password" autoComplete="new-password" hint="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <Banner tone="error">{error}</Banner>}
        <Button type="submit" loading={busy} block disabled={!name.trim() || !email || !password}>
          Create account
        </Button>
        <p className="text-center text-body-sm text-muted">
          Already have an account?{" "}
          <Link className="font-semibold text-action" href="/login">
            Sign in
          </Link>
        </p>
      </form>}
    </AuthLayout>
  );
}
