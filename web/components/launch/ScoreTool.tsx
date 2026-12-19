"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Info } from "lucide-react";
import { chainById, GRADE_LINES, type FixTool, type Grade, type SecurityScore } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { prefillHref } from "@/lib/prefill";
import { ago } from "@/lib/time";
import { AddressForm, type AddressQuery } from "../AddressForm";
import { AddressChip, ErrorBox, SeverityTag, Skeleton } from "../ui";
import { ShareBar } from "./ShareBar";

export interface ScoreResponse extends SecurityScore {
  chainId: number;
  address: string;
  source: string;
  txsChecked: number;
  checkedAt: number;
}

const FIX_PATH: Record<FixTool, string> = { wallet: "/wallet", address: "/address", exit: "/exit" };

export const GRADE_STYLE: Record<Grade, { text: string; ring: string }> = {
  A: { text: "text-clear", ring: "border-clear/50 bg-clear-bg" },
  B: { text: "text-clear", ring: "border-clear/40 bg-clear-bg" },
  C: { text: "text-warning", ring: "border-warning/40 bg-warning-bg" },
  D: { text: "text-warning", ring: "border-warning/50 bg-warning-bg" },
  F: { text: "text-danger", ring: "border-danger/50 bg-danger-bg" },
};

export function ScoreTool({ initial }: { initial?: AddressQuery }) {
  const [query, setQuery] = useState<AddressQuery | null>(initial ?? null);
  const q = useQuery({
    queryKey: ["score", query?.chainId, query?.address.toLowerCase()],
    queryFn: () => api<ScoreResponse>(`/api/score?chain=${query!.chainId}&address=${query!.address}`),
    enabled: !!query,
    retry: false,
    staleTime: 60_000,
  });

  return (
    <div className="space-y-8">
      {!initial && (
        <div className="max-w-2xl">
          <AddressForm onSubmit={setQuery} loading={q.isFetching} cta="Get the grade" />
        </div>
      )}
      <div aria-live="polite">
        {q.isFetching && <ScoreSkeleton />}
        {!q.isFetching && q.error && <ErrorBox onRetry={() => q.refetch()}>{errorText(q.error)}</ErrorBox>}
        {!q.isFetching && q.data && <ScoreView s={q.data} />}
      </div>
    </div>
  );
}

function ScoreSkeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
      <Skeleton className="h-52" />
      <div className="space-y-2">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
    </div>
  );
}

function ScoreView({ s }: { s: ScoreResponse }) {
  const chain = chainById(s.chainId)!;
  const style = GRADE_STYLE[s.grade];
  const share = `/score/${chain.key}/${s.address}`;
  return (
    <div className="hf-rise space-y-6">
      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <div className={`flex flex-col items-center justify-center rounded-[var(--radius-card)] border p-6 ${style.ring}`}>
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted">Security grade</span>
          <span className={`pc-display text-[120px] leading-none ${style.text}`} aria-label={`Grade ${s.grade}`}>
            {s.grade}
          </span>
          <span className="font-mono text-sm text-muted">{s.points} / 100</span>
        </div>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 text-sm text-muted">
              <AddressChip address={s.address} chainId={s.chainId} /> on {chain.name}
            </div>
            <ShareBar path={share} text={`Morblet gave my wallet a ${s.grade} on ${chain.name} (${s.points}/100). Grade yours:`} />
          </div>
          {s.items.length === 0 ? (
            <p className="rounded-[var(--radius-card)] border border-line bg-raised px-4 py-4 text-sm text-text">Nothing risky in what was read: approvals look fine, no unknown smart-account code, no planted look-alikes.</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line">
              {s.items.map((i) => (
                <li key={i.id} className="flex flex-col gap-3 bg-raised px-4 py-3 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <SeverityTag severity={i.severity} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text">
                        {i.title}
                        {i.points > 0 && <span className="ml-2 font-mono text-xs font-normal text-danger">−{i.points}</span>}
                      </p>
                      <p className="mt-0.5 text-sm text-muted">{i.detail}</p>
                    </div>
                  </div>
                  <Link href={i.fix.tool === "exit" ? FIX_PATH.exit : prefillHref(FIX_PATH[i.fix.tool], s.chainId, s.address)} className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-[var(--radius-ctl)] bg-surface-2 px-3 text-sm font-semibold text-text transition-colors hover:bg-surface sm:self-center">
                    {i.fix.label} <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {s.partial && (
            <div className="flex gap-2 rounded-[var(--radius-card)] border border-warning/40 bg-warning-bg px-4 py-3 text-sm text-text">
              <Info className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              <div>
                <p className="font-semibold">The real grade may be lower.</p>
                <ul className="mt-1 list-disc pl-4 text-muted">
                  {s.partialReasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
      <p className="text-xs text-faint">
        {s.counts.approvals} open approval{s.counts.approvals === 1 ? "" : "s"} · {s.txsChecked} transactions read from {s.source} · checked {ago(Math.floor(s.checkedAt / 1000))} · grade lines {GRADE_LINES.map((g) => `${g.grade} ${g.min}+`).slice(0, 4).join(", ")}, F below
      </p>
    </div>
  );
}
