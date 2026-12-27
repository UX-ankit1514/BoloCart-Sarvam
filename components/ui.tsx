"use client";
// Shared UI primitives built on DESIGN.md tokens. Text buttons are pills,
// icon buttons are 14px-radius squares, cards are 24px, sheets 32px.
import { forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import NextLink from "next/link";
import { AlertTriangle, CheckCircle2, CircleDashed, Clock3, Loader2, RotateCcw, X, XCircle } from "lucide-react";
import type { OrderStatus } from "@/lib/domain/types";
import { STATUS_LABEL } from "@/lib/domain/order-state";
import { formatPaise } from "@/lib/domain/money";

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

/** `stock` marks the one action that adds goods to the shelf, so it is never mistaken for billing. */
type Variant = "primary" | "night" | "outline" | "ghost" | "danger" | "soft" | "stock";
type Size = "lg" | "md" | "sm";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  block?: boolean;
  icon?: ReactNode;
}

const VARIANTS: Record<Variant, string> = {
  primary: "grad-action text-white shadow-[var(--shadow-cta)] hover:brightness-95 active:bg-action-pressed",
  night: "bg-night text-white shadow-sm hover:bg-[#23262d]",
  outline: "bg-surface text-ink border border-control hover:bg-surface-soft hover:border-control-strong",
  ghost: "bg-transparent text-action hover:bg-sky-50",
  danger: "bg-coral-soft text-coral-text hover:brightness-95",
  soft: "bg-sky-100 text-sky-800 hover:brightness-97",
  stock: "bg-meadow-text text-white shadow-sm hover:brightness-95",
};
const SIZES: Record<Size, string> = {
  lg: "min-h-[52px] px-6 text-label",
  md: "min-h-11 px-5 text-label",
  sm: "min-h-11 px-4 text-body-sm",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "lg", loading, block, icon, className, children, disabled, ...rest },
  ref,
) {
  const isDisabled = disabled || loading;
  return (
    <button
      ref={ref}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[transform,background,filter] duration-150 ease-[var(--ease-standard)] active:scale-[0.97]",
        SIZES[size],
        isDisabled ? "cursor-not-allowed bg-surface-sunken text-faint shadow-none [background-image:none] border-transparent" : VARIANTS[variant],
        block && "w-full",
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="spin size-[18px]" aria-hidden /> : icon}
      {children}
    </button>
  );
});

/** `plain` drops the box for icons that sit inside another control or row. The 44 px target stays. */
export function IconButton({ label, children, className, badge, plain, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; badge?: boolean; plain?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cx(
        "relative inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] text-ink transition-[transform,background-color] duration-150 active:scale-[0.97] hover:bg-surface-soft disabled:opacity-50",
        !plain && "border border-hairline bg-surface shadow-xs",
        className,
      )}
      {...rest}
    >
      {children}
      {badge && <span className="absolute right-2 top-2 size-2 rounded-full bg-coral ring-2 ring-white" aria-hidden />}
    </button>
  );
}

export function Card({ children, className, as: As = "div", ...rest }: { children: ReactNode; className?: string; as?: "div" | "section" | "li" | "article" } & Record<string, unknown>) {
  return (
    <As className={cx("rounded-card border border-hairline bg-surface p-5 shadow-sm", className)} {...rest}>
      {children}
    </As>
  );
}

const STATUS_STYLE: Record<OrderStatus, { cls: string; Icon: typeof Clock3 }> = {
  DRAFT: { cls: "bg-surface-sunken text-ink-soft", Icon: CircleDashed },
  PENDING_REVIEW: { cls: "bg-sun-soft text-sun-text", Icon: Clock3 },
  RETURNED_FOR_CORRECTION: { cls: "bg-sky-100 text-sky-800", Icon: RotateCcw },
  FINALIZED: { cls: "bg-meadow-soft text-meadow-text", Icon: CheckCircle2 },
  CANCELLED: { cls: "bg-surface-sunken text-ink-soft", Icon: XCircle },
  VOIDED: { cls: "bg-surface-sunken text-ink-soft", Icon: XCircle },
};

export function StatusTag({ status }: { status: OrderStatus }) {
  const { cls, Icon } = STATUS_STYLE[status];
  return (
    <span className={cx("inline-flex h-6 items-center gap-1 rounded-tag px-2 text-caption font-semibold", cls)}>
      <Icon className="size-3" aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Tag({ tone = "neutral", icon, children }: { tone?: "neutral" | "warn" | "error" | "success" | "info"; icon?: ReactNode; children: ReactNode }) {
  const cls = {
    neutral: "bg-surface-sunken text-ink-soft",
    warn: "bg-sun-soft text-sun-text",
    error: "bg-coral-soft text-coral-text",
    success: "bg-meadow-soft text-meadow-text",
    info: "bg-sky-100 text-sky-800",
  }[tone];
  return <span className={cx("inline-flex min-h-6 items-center gap-1 rounded-tag px-2 py-0.5 text-caption font-semibold", cls)}>{icon}{children}</span>;
}

export function Money({ paise, className, fixed }: { paise: number; className?: string; fixed?: boolean }) {
  return <span className={cx("tnum", className)}>{formatPaise(paise, { fixed })}</span>;
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string | null;
}
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, hint, error, className, id, ...rest }, ref) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={fid} className="text-body-sm font-medium text-ink-soft">
        {label}
      </label>
      <input
        ref={ref}
        id={fid}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        className={cx(
          "h-[52px] rounded-md border bg-surface px-4 text-body text-ink placeholder:text-faint transition focus:border-sky-500",
          error ? "border-[1.5px] border-coral" : "border-control hover:border-control-strong",
        )}
        {...rest}
      />
      {(error || hint) && (
        <p id={`${fid}-msg`} className={cx("text-caption", error ? "text-coral-text" : "text-muted")}>
          {error || hint}
        </p>
      )}
    </div>
  );
});

export function SelectField({ label, children, className, id, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={fid} className="text-body-sm font-medium text-ink-soft">
        {label}
      </label>
      <select id={fid} className="h-[52px] rounded-md border border-control bg-surface px-4 text-body text-ink focus:border-sky-500" {...rest}>
        {children}
      </select>
    </div>
  );
}

/** Accessible modal bottom sheet (mobile) / centered dialog (desktop) on the native <dialog>. */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-label={title}
      className="m-0 mt-auto w-full max-w-none bg-transparent p-0 backdrop:bg-ink/40 sm:m-auto sm:max-w-[560px]"
    >
      {open && (
        <div className="sheet-in flex max-h-[88dvh] flex-col rounded-t-[32px] bg-surface shadow-lg sm:rounded-[32px]">
          <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
            <h2 className="text-title-3 font-semibold">{title}</h2>
            <IconButton label="Close" onClick={onClose} >
              <X className="size-5" />
            </IconButton>
          </div>
          <div className="scroll-contain flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          {footer && <div className="border-t border-hairline px-5 pb-[calc(16px+env(safe-area-inset-bottom,0px))] pt-4">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-control bg-surface/60 px-6 py-10 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-sky-100 text-sky-800">{icon}</div>
      <p className="max-w-full text-headline font-semibold [overflow-wrap:anywhere]">{title}</p>
      {body && <p className="max-w-xs text-body-sm text-muted">{body}</p>}
      {action}
    </div>
  );
}

export function Banner({ tone = "info", children, icon }: { tone?: "info" | "warn" | "error" | "success"; children: ReactNode; icon?: ReactNode }) {
  const cls = {
    info: "bg-sky-100 text-sky-800",
    warn: "bg-sun-soft text-sun-text",
    error: "bg-coral-soft text-coral-text",
    success: "bg-meadow-soft text-meadow-text",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("flex items-start gap-2 rounded-md px-4 py-3 text-body-sm font-medium", cls)}>
      {icon ?? (tone === "error" || tone === "warn" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> : null)}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-md bg-surface-sunken", className)} aria-hidden />;
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-[26px] bg-surface-sunken p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "min-h-11 flex-1 rounded-full px-3 text-body-sm font-semibold transition-colors",
            value === o.value ? "bg-surface text-action shadow-xs" : "text-ink-soft",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A link styled as a button (avoids nesting <button> inside <a>). */
export function LinkButton({
  href,
  variant = "primary",
  size = "lg",
  block,
  icon,
  children,
  className,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  block?: boolean;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <NextLink
      href={href}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[transform,background,filter] duration-150 active:scale-[0.97]",
        SIZES[size],
        VARIANTS[variant],
        block && "w-full",
        className,
      )}
    >
      {icon}
      {children}
    </NextLink>
  );
}
