import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import type { Launch } from "@/lib/launch";

/**
 * The page a launch feature shows while its flag is off: what it is, what it does, and a static
 * preview built from the real feature (its real steps, chains, weights or list). No invented numbers.
 */
export function ComingSoon({ launch, points, preview, meanwhile }: { launch: Launch; points: string[]; preview: ReactNode; meanwhile: { href: string; label: string } }) {
  const Icon = launch.icon;
  return (
    <div className="relative overflow-hidden">
      <div className="pc-lattice pointer-events-none absolute inset-0 opacity-30 [mask-image:radial-gradient(ellipse_at_80%_10%,black,transparent_60%)]" aria-hidden />
      <div className="relative mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <p className="flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.16em] text-accent">
          <span className="pc-lattice pc-mark shrink-0" aria-hidden />
          On the bench
        </p>
        <h1 className="pc-display mt-4 flex flex-wrap items-center gap-3 text-[48px] leading-[0.95] text-text sm:text-[72px]">
          <Icon className="size-9 shrink-0 text-accent sm:size-12" aria-hidden />
          {launch.name}
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-8 text-muted">{launch.line}</p>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_1.35fr] lg:items-start">
          <div>
            <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Inside</h2>
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {points.map((p, i) => (
                <li key={p} className="flex gap-4 py-4 text-sm leading-6 text-text">
                  <span className="font-mono text-xs text-accent">{String(i + 1).padStart(2, "0")}</span>
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-muted">
              Meanwhile:{" "}
              <Link href={meanwhile.href} className="inline-flex items-center gap-1 font-semibold text-accent hover:text-accent-strong">
                {meanwhile.label} <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </p>
          </div>
          <figure className="rounded-[var(--radius-card)] border border-line bg-raised">
            <figcaption className="flex items-center justify-between border-b border-line px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
              <span>Preview</span>
              <span className="rounded-[2px] bg-accent/15 px-2 py-0.5 text-accent">Soon</span>
            </figcaption>
            <div className="p-4 sm:p-5">{preview}</div>
          </figure>
        </div>
      </div>
    </div>
  );
}
