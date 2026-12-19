"use client";

import { ArrowDownLeft, ArrowUpRight, KeyRound, FlaskConical } from "lucide-react";
import { chainById, type SimExplanation, type SimLine } from "@morblet/core";
import { Skeleton } from "./ui";

const ICON: Record<SimLine["direction"], { icon: typeof ArrowUpRight; tone: string; label: string }> = {
  out: { icon: ArrowUpRight, tone: "text-danger bg-danger-bg", label: "Out" },
  in: { icon: ArrowDownLeft, tone: "text-clear bg-clear-bg", label: "In" },
  approve: { icon: KeyRound, tone: "text-warning bg-warning-bg", label: "Access" },
};

export type SimState =
  | { status: "idle"; reason?: string }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; result: SimExplanation; chainId: number; at: string };

/** "What changes in your wallet": the result of running the transaction against the live chain. */
export function SimulationView({ state }: { state: SimState }) {
  if (state.status === "idle") {
    if (!state.reason) return null;
    return (
      <p className="flex gap-2 rounded-[var(--radius-ctl)] border border-dashed border-line-strong px-3 py-2.5 text-sm text-muted">
        <FlaskConical className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
        {state.reason}
      </p>
    );
  }
  if (state.status === "loading") {
    return (
      <div className="rounded-[var(--radius-card)] border border-line bg-raised p-4">
        <p className="text-sm text-muted">Dry-running it on the live chain…</p>
        <Skeleton className="mt-3 h-9 w-full" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <p className="rounded-[var(--radius-ctl)] border border-warning/40 bg-warning-bg px-3 py-2.5 text-sm text-text">
        Couldn&apos;t simulate it: {state.message} The decoded call below still applies.
      </p>
    );
  }
  const { result, chainId, at } = state;
  const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-raised">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-2.5">
        <p className="text-sm font-semibold text-text">{result.title}</p>
        <p className="text-xs text-faint">
          Simulated on {chainById(chainId)?.short ?? chainId} at {time}
        </p>
      </div>
      {result.lines.length > 0 && (
        <ul className="divide-y divide-line">
          {result.lines.map((l, i) => {
            const s = ICON[l.direction];
            return (
              <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className={`grid size-7 shrink-0 place-items-center rounded-[var(--radius-ctl)] ${s.tone}`} aria-label={s.label}>
                  <s.icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 break-words text-text">{l.text}</span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="border-t border-line px-4 py-2 text-xs text-faint">Based on the chain right now. A contract can behave differently when the transaction is actually mined.</p>
    </div>
  );
}
