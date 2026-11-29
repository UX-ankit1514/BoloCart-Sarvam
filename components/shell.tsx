"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, FlaskConical, Home, Mic, Package, ReceiptText, ScrollText, UserRound, Users, WifiOff } from "lucide-react";
import type { Role } from "@/lib/domain/types";
import { Splash, useConfig, useOnline, useSession } from "./providers";
import { Banner, Button, cx, IconButton, Sheet } from "./ui";

/** Client-side guard for navigation. The server enforces the same rules on every request. */
export function RoleGate({ role, children }: { role: Role; children: ReactNode }) {
  const session = useSession();
  const router = useRouter();
  useEffect(() => {
    if (session.status === "signed-out") router.replace("/login");
    else if (session.status === "needs-store") router.replace("/onboarding");
    else if (session.status === "revoked") router.replace("/onboarding?revoked=1");
    else if (session.status === "ready" && session.role !== role) router.replace(session.role === "OWNER" ? "/owner" : "/helper");
  }, [session.status, session.role, role, router]);
  if (session.status === "error") {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
        <Banner tone="error">{session.error ?? "Could not load your account."}</Banner>
        <Button onClick={() => void session.refresh()}>Try again</Button>
      </div>
    );
  }
  if (session.status !== "ready" || session.role !== role) return <Splash />;
  return <>{children}</>;
}

const OWNER_TABS = [
  { href: "/owner", label: "Home", Icon: Home, exact: true },
  { href: "/owner/bills", label: "Bills", Icon: ReceiptText },
  { href: "/owner/inventory", label: "Inventory", Icon: Package },
  { href: "/owner/team", label: "Team", Icon: Users },
];
const HELPER_TABS = [
  { href: "/helper", label: "New order", Icon: Mic, exact: true },
  { href: "/helper/orders", label: "My orders", Icon: ScrollText },
  { href: "/helper/profile", label: "Profile", Icon: UserRound },
];

export function Dock({ role }: { role: Role }) {
  const pathname = usePathname();
  const tabs = role === "OWNER" ? OWNER_TABS : HELPER_TABS;
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[calc(12px+env(safe-area-inset-bottom,0px))] print:hidden"
    >
      <ul className="mx-auto flex h-16 max-w-[520px] items-center justify-around rounded-[32px] border border-hairline bg-surface/95 px-2 shadow-lg backdrop-blur-xl">
        {tabs.map(({ href, label, Icon, exact }) => {
          const active = exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "mx-auto flex h-12 max-w-[112px] flex-col items-center justify-center gap-0.5 rounded-full text-micro font-semibold transition active:scale-[0.97]",
                  active ? "bg-sky-100 text-action" : "text-faint hover:text-ink-soft",
                )}
              >
                <Icon className="size-[22px]" aria-hidden strokeWidth={active ? 2.25 : 1.75} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AppShell({ role, children }: { role: Role; children: ReactNode }) {
  return (
    <RoleGate role={role}>
      <div className="min-h-dvh pb-dock">
        <SystemBanners />
        <div className="mx-auto w-full max-w-[560px]">{children}</div>
      </div>
      <Dock role={role} />
    </RoleGate>
  );
}

export function SystemBanners() {
  const online = useOnline();
  const cfg = useConfig();
  return (
    <>
      {!online && (
        <div className="sticky top-0 z-30 bg-sun-soft px-4 py-2 text-center text-body-sm font-medium text-sun-text safe-top" role="status">
          <WifiOff className="mr-1 inline size-4 align-[-3px]" aria-hidden />
          You&apos;re offline. Drafts are saved on this device; sending and billing wait for the connection.
        </div>
      )}
      {cfg.configErrors.length > 0 && (
        <div className="p-4">
          <Banner tone="error">Server configuration problem: {cfg.configErrors.join("; ")}</Banner>
        </div>
      )}
    </>
  );
}

export function PageHeader({
  title,
  eyebrow,
  back,
  actions,
  sky,
  children,
}: {
  title: string;
  eyebrow?: string;
  back?: string;
  actions?: ReactNode;
  sky?: boolean;
  children?: ReactNode;
}) {
  const router = useRouter();
  return (
    <header className={cx("px-5 pb-4 pt-[calc(20px+env(safe-area-inset-top,0px))]", sky && "sky-header")}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {back && (
            <IconButton label="Back" onClick={() => (window.history.length > 1 ? router.back() : router.push(back))}>
              <ArrowLeft className="size-5" />
            </IconButton>
          )}
          <div className="min-w-0">
            {eyebrow && <p className="truncate text-body-sm text-muted">{eyebrow}</p>}
            <h1 className="truncate text-title-2 font-semibold">{title}</h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <DemoBadge />
          {actions}
        </div>
      </div>
      {children}
    </header>
  );
}

export function DemoBadge() {
  const cfg = useConfig();
  const [open, setOpen] = useState(false);
  if (cfg.mode !== "demo" && cfg.voice.provider === "bolna") return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-1 rounded-full bg-sun-soft px-3 text-caption font-semibold text-sun-text active:scale-[0.97]"
        aria-haspopup="dialog"
      >
        <FlaskConical className="size-3.5" aria-hidden />
        {cfg.mode === "demo" ? "Demo mode" : "Demo voice"}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="What's real in this mode">
        <div className="flex flex-col gap-3 text-body-sm text-ink-soft">
          {cfg.mode === "demo" ? (
            <>
              <p>
                <b className="text-ink">Data:</b> local Firebase Auth and Firestore <b>emulators</b> with a synthetic store, synthetic accounts and an illustrative catalog. Nothing leaves this machine except browser speech recognition (below).
              </p>
              <p>
                <b className="text-ink">Real:</b> sign-in, roles, live owner–helper sync, server-side bill calculation, atomic finalization and inventory deduction, low-stock alerts, receipts.
              </p>
            </>
          ) : (
            <p>
              <b className="text-ink">Data:</b> live Firebase project.
            </p>
          )}
          {cfg.voice.provider === "browser" ? (
            <p>
              <b className="text-ink">Voice:</b> <b>Demo voice</b> — your browser&apos;s speech recognition (Chrome sends audio to its own speech service) turns speech into text, then a <b>rule-based parser (no AI)</b> on our server extracts items. Live AI voice (Bolna) is off because its credentials are not configured.
            </p>
          ) : (
            <p>
              <b className="text-ink">Voice:</b> live Bolna voice agent (speech-to-text, language model and speech) calling our authorized backend tools.
            </p>
          )}
          <p>
            <b className="text-ink">Simulated:</b> payments are only <i>recorded</i> (no money moves). Receipts are retail receipts, not GST invoices. WhatsApp opens a chat with a prefilled message — nothing is sent automatically.
          </p>
        </div>
      </Sheet>
    </>
  );
}
