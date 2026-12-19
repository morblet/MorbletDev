import { MARK_PATH } from "@/lib/mark";

/** Morblet mark: a dark M on a square in the current color (text-accent for the brand violet). Works from 16px up. */
export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" fill="currentColor" />
      <path d={MARK_PATH} fill="var(--accent-ink)" fillRule="evenodd" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className ?? ""}`}>
      <LogoMark size={22} className="text-accent" />
      <span className="text-[17px] text-text">Morblet</span>
    </span>
  );
}
