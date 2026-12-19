"use client";

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AlertOctagon, AlertTriangle, Check, CheckCircle2, Copy, ExternalLink, Info, Loader2 } from "lucide-react";
import type { Flag, Severity, Verdict } from "@morblet/core";
import { chainById, explorerAddress, shortAddress } from "@morblet/core";

export function Button({
  variant = "primary",
  loading,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; loading?: boolean }) {
  const styles = {
    primary: "pc-bars bg-accent text-accent-ink hover:bg-accent-strong",
    secondary: "bg-surface-2 text-text border border-line-strong hover:border-accent/60",
    ghost: "text-muted hover:text-text hover:bg-surface",
    danger: "pc-bars bg-danger text-bg hover:brightness-110",
  }[variant];
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-ctl)] px-4 text-sm font-semibold transition-[background,border,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className ?? ""}`}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export const inputClass =
  "w-full rounded-[var(--radius-ctl)] border border-line bg-raised px-3 py-2.5 text-sm text-text placeholder:text-faint transition-colors hover:border-line-strong focus:border-accent/70 focus:outline-none";

export function Label({ children, htmlFor, hint }: { children: ReactNode; htmlFor?: string; hint?: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px] font-medium text-muted">
      <span>{children}</span>
      {hint && <span className="text-xs font-normal text-faint">{hint}</span>}
    </label>
  );
}

const SEV: Record<Severity, { icon: typeof Info; text: string; bg: string; label: string }> = {
  danger: { icon: AlertOctagon, text: "text-danger", bg: "bg-danger-bg", label: "Danger" },
  warning: { icon: AlertTriangle, text: "text-warning", bg: "bg-warning-bg", label: "Review" },
  info: { icon: Info, text: "text-info", bg: "bg-info-bg", label: "Note" },
};

export function SeverityTag({ severity }: { severity: Severity }) {
  const s = SEV[severity];
  const Icon = s.icon;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-ctl)] px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${s.text} ${s.bg}`}>
      <Icon className="size-3" aria-hidden />
      {s.label}
    </span>
  );
}

export function FlagList({ flags }: { flags: Flag[] }) {
  if (!flags.length) return null;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line">
      {flags.map((f, i) => (
        <li key={`${f.id}-${i}`} className="flex gap-3 bg-raised px-4 py-3">
          <SeverityTag severity={f.severity} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text">{f.title}</p>
            <p className="mt-0.5 text-sm text-muted">{f.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const VERDICT: Record<Verdict, { title: string; text: string; ring: string; icon: typeof Info }> = {
  danger: { title: "Danger", text: "text-danger", ring: "border-danger/50 bg-danger-bg", icon: AlertOctagon },
  review: { title: "Review before you continue", text: "text-warning", ring: "border-warning/40 bg-warning-bg", icon: AlertTriangle },
  clear: { title: "Nothing unusual found", text: "text-clear", ring: "border-clear/40 bg-clear-bg", icon: CheckCircle2 },
};

/** The result moment: a sweep line passes once, then the verdict settles. */
export function VerdictBanner({ verdict, title, children }: { verdict: Verdict; title?: string; children?: ReactNode }) {
  const v = VERDICT[verdict];
  const Icon = v.icon;
  return (
    <div className={`hf-rise relative overflow-hidden rounded-[var(--radius-card)] border px-5 py-4 ${v.ring}`} role="status">
      <div className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/5 to-transparent hf-sweep" aria-hidden />
      <div className="flex items-start gap-3">
        <Icon className={`mt-0.5 size-5 shrink-0 ${v.text}`} aria-hidden />
        <div className="min-w-0">
          <p className={`font-semibold ${v.text}`}>{title ?? v.title}</p>
          {children && <div className="mt-1 text-sm text-muted">{children}</div>}
        </div>
      </div>
    </div>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={`${label}: ${value}`}
      onClick={() => {
        navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        }).catch(() => {});
      }}
      className="inline-flex size-6 items-center justify-center rounded text-faint transition-colors hover:bg-surface-2 hover:text-text"
    >
      {done ? <Check className="size-3.5 text-clear" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
    </button>
  );
}

export function AddressChip({ address, chainId, label, full }: { address: string; chainId?: number; label?: string; full?: boolean }) {
  const chain = chainId ? chainById(chainId) : undefined;
  return (
    <span className="inline-flex min-w-0 items-center gap-1 align-middle">
      {label && <span className="truncate text-text">{label}</span>}
      <span className={`font-mono text-[13px] ${label ? "text-faint" : "text-text"} ${full ? "break-all" : ""}`} title={address}>
        {full ? address : shortAddress(address)}
      </span>
      <CopyButton value={address} label="Copy address" />
      {chain && (
        <a href={explorerAddress(chain, address)} target="_blank" rel="noreferrer noopener" aria-label="Open in explorer" className="inline-flex size-6 items-center justify-center rounded text-faint hover:bg-surface-2 hover:text-text">
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      )}
    </span>
  );
}

export function ErrorBox({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-danger/40 bg-danger-bg px-4 py-3 text-sm text-text" role="alert">
      <span>{children}</span>
      {onRetry && (
        <Button variant="secondary" className="h-8 px-3" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={`hf-skeleton ${className ?? ""}`} aria-hidden />;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[var(--radius-card)] border border-line bg-raised ${className ?? ""}`}>{children}</div>;
}

export function PageHeader({ eyebrowIcon, title, lead }: { eyebrowIcon?: ReactNode; title: string; lead: string }) {
  return (
    <header className="mb-8 max-w-2xl">
      <h1 className="pc-display flex items-center gap-3 text-[44px] text-text sm:text-[56px]">
        {eyebrowIcon}
        {title}
      </h1>
      <p className="mt-3 text-base text-muted">{lead}</p>
    </header>
  );
}
