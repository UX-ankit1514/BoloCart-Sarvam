import type { ReactNode } from "react";

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="sky-hero flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-end gap-6 px-5 pb-[calc(24px+env(safe-area-inset-bottom,0px))] pt-[calc(40px+env(safe-area-inset-top,0px))] sm:justify-center">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="grad-ember flex size-16 items-center justify-center rounded-full text-title-2 font-bold text-white shadow-[var(--shadow-ember)]" aria-hidden>
            B
          </div>
          <p className="text-caption font-semibold uppercase tracking-[0.06em] text-sky-900">BoloCart · Speak. Bill. Manage.</p>
          <h1 className="text-title-1 font-semibold text-ink">{title}</h1>
          <p className="max-w-[30ch] text-body-sm text-ink-soft">{subtitle}</p>
        </div>
        <div className="rounded-[32px] border border-white/70 bg-surface/95 p-5 shadow-lg backdrop-blur-xl">{children}</div>
      </div>
    </main>
  );
}
