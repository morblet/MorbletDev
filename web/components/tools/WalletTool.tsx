"use client";

import { useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { chainById, explorerTx, knownContract, type Flag } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { allowanceText, kindText, revokeCall, tokenText, walletError, type ApprovalRow } from "@/lib/revoke";
import { ago } from "@/lib/time";
import { useWalletTx } from "@/lib/useWalletTx";
import { AddressForm, type AddressQuery } from "../AddressForm";
import { ConnectButton } from "../ConnectButton";
import { AddressChip, Button, ErrorBox, FlagList, SeverityTag, Skeleton } from "../ui";

export interface HealthResponse {
  chainId: number;
  address: string;
  approvals: ApprovalRow[];
  delegate: string | null;
  health: { score: number; grade: "Good" | "Fair" | "At risk"; flags: Flag[] };
  lookalikes: number | null;
  txsChecked: number;
  historyComplete: boolean;
  unreadable?: number;
  source: string;
  checkedAt: number;
}

const rowKey = (a: ApprovalRow) => `${a.kind}:${a.token}:${a.spender}:${a.tokenId ?? ""}`;

type RowState = { status: "wallet" | "pending" | "done" | "error"; hash?: string; error?: string };

export function WalletTool() {
  const [query, setQuery] = useState<AddressQuery | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<HealthResponse | null>(null);

  async function load(q: AddressQuery) {
    setQuery(q);
    setLoading(true);
    setError(null);
    setData(null);
    try {
      setData(await api<HealthResponse>(`/api/approvals?chain=${q.chainId}&address=${q.address}`));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="max-w-2xl">
        <AddressForm onSubmit={load} loading={loading} cta="Check wallet" />
      </div>
      <div aria-live="polite">
        {loading && <HealthSkeleton />}
        {error && <ErrorBox onRetry={query ? () => void load(query) : undefined}>{error}</ErrorBox>}
        {data && <HealthView d={data} onRefresh={() => query && void load(query)} />}
      </div>
    </div>
  );
}

function HealthSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <Skeleton className="h-56 w-full" />
      <div className="space-y-3">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    </div>
  );
}

function ScoreDial({ score, grade }: { score: number; grade: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const color = grade === "Good" ? "var(--clear)" : grade === "Fair" ? "var(--warning)" : "var(--danger)";
  return (
    <div className="relative mx-auto size-40">
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--line)" strokeWidth="8" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-4xl text-text tabular">{score}</span>
        <span className="text-sm" style={{ color }}>
          {grade}
        </span>
      </div>
    </div>
  );
}

function HealthView({ d, onRefresh }: { d: HealthResponse; onRefresh: () => void }) {
  const { address: connected } = useAccount();
  const tx = useWalletTx();
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const chain = chainById(d.chainId);
  const isOwner = connected?.toLowerCase() === d.address.toLowerCase();
  const active = d.approvals.filter((a) => a.risk !== "info" || !a.reasons.some((r) => r.startsWith("Expired")));
  const openCount = active.filter((a) => rows[rowKey(a)]?.status !== "done").length;
  const delegateKnown = d.delegate ? knownContract(d.delegate) : undefined;

  async function revoke(a: ApprovalRow, key: string) {
    setRows((s) => ({ ...s, [key]: { status: "wallet" } }));
    try {
      const hash = await tx.write(d.chainId, revokeCall(a) as never);
      setRows((s) => ({ ...s, [key]: { status: "pending", hash } }));
      await tx.wait(hash, d.chainId);
      setRows((s) => ({ ...s, [key]: { status: "done", hash } }));
    } catch (e) {
      setRows((s) => ({ ...s, [key]: { ...s[key], status: "error", error: walletError(e) } }));
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="space-y-4">
        <div className="hf-rise rounded-[var(--radius-card)] border border-line bg-raised p-5">
          <ScoreDial score={d.health.score} grade={d.health.grade} />
          <p className="mt-4 text-center text-sm text-muted">
            {chain?.name} · {d.txsChecked.toLocaleString("en-US")} transactions read{!d.historyComplete && " (latest)"}
          </p>
          <p className="mt-1 text-center text-xs text-faint">Checked {new Date(d.checkedAt).toLocaleTimeString("en-US")} via {d.source}</p>
          <Button variant="ghost" className="mt-3 w-full" onClick={onRefresh}>
            Check again
          </Button>
        </div>
        {d.delegate && (
          <div className={`rounded-[var(--radius-card)] border p-4 text-sm ${delegateKnown ? "border-line" : "border-danger/50 bg-danger-bg"}`}>
            <p className="font-semibold text-text">{delegateKnown ? "Smart account enabled" : "Unknown smart-account code"}</p>
            <p className="mt-1 text-muted">
              Runs <AddressChip address={d.delegate} chainId={d.chainId} label={delegateKnown?.label} />
            </p>
            {!delegateKnown && (
              <p className="mt-2 text-muted">
                If you didn&apos;t set this, the code may control your wallet.{" "}
                <Link href="/exit" className="font-semibold text-danger underline-offset-2 hover:underline">
                  Move your funds
                </Link>
                .
              </p>
            )}
          </div>
        )}
        {d.lookalikes !== null && d.lookalikes > 0 && (
          <Link href="/address" className="block rounded-[var(--radius-card)] border border-warning/40 bg-warning-bg p-4 text-sm hover:brightness-110">
            <span className="font-semibold text-warning">{d.lookalikes} look-alike addresses</span>
            <span className="mt-1 block text-muted">were sent to this wallet. See them in Poison Guard.</span>
          </Link>
        )}
      </aside>

      <section className="min-w-0 space-y-4">
        <FlagList flags={d.health.flags} />
        {!!d.unreadable && (
          <p className="rounded-[var(--radius-ctl)] border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-text">
            {d.unreadable} approval{d.unreadable === 1 ? "" : "s"} could not be read from the chain. Run the check again to pick {d.unreadable === 1 ? "it" : "them"} up.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            {openCount} open approval{openCount === 1 ? "" : "s"}
          </h2>
          {!isOwner && active.length > 0 && (
            <div className="flex items-center gap-3 text-sm text-muted">
              <span>Connect this wallet to revoke</span>
              <ConnectButton className="h-9" />
            </div>
          )}
        </div>
        {active.length === 0 ? (
          <p className="rounded-[var(--radius-card)] border border-line bg-raised px-4 py-6 text-sm text-muted">No open approvals found in this wallet&apos;s history on {chain?.name}.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-raised">
            {active.map((a) => {
              const key = rowKey(a);
              const st = rows[key];
              return (
                <li key={key} className={`grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center ${st?.status === "done" ? "opacity-60" : ""}`}>
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityTag severity={a.risk} />
                      <span className="font-semibold text-text">{tokenText(a)}</span>
                      <span className="text-xs text-faint">{kindText(a.kind)}</span>
                      <span className="font-mono text-sm text-muted">{allowanceText(a)}</span>
                    </div>
                    <p className="text-sm text-muted">
                      Spender <AddressChip address={a.spender} chainId={d.chainId} label={a.spenderLabel ?? a.spenderName} />
                    </p>
                    {a.reasons.length > 0 && <p className="text-sm text-faint">{a.reasons.join(" ")}</p>}
                    {a.lastTime ? <p className="text-xs text-faint">Set {ago(a.lastTime)}</p> : null}
                  </div>
                  <div className="flex flex-col items-start gap-1 sm:items-end">
                    {st?.status === "done" ? (
                      <span className="inline-flex items-center gap-1.5 text-sm text-clear">
                        <CheckCircle2 className="size-4" aria-hidden /> Revoked
                      </span>
                    ) : (
                      <Button variant={a.risk === "danger" ? "danger" : "secondary"} className="h-9" disabled={!isOwner || st?.status === "wallet" || st?.status === "pending"} onClick={() => void revoke(a, key)}>
                        {st?.status === "wallet" ? (
                          <>
                            <Loader2 className="size-4 animate-spin" aria-hidden /> Confirm in wallet
                          </>
                        ) : st?.status === "pending" ? (
                          <>
                            <Loader2 className="size-4 animate-spin" aria-hidden /> Confirming
                          </>
                        ) : (
                          "Revoke"
                        )}
                      </Button>
                    )}
                    {st?.hash && chain && (
                      <a href={explorerTx(chain, st.hash)} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-xs text-faint hover:text-text">
                        View transaction <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                    {st?.status === "error" && <span className="max-w-60 text-xs text-danger">{st.error}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-sm text-faint">Revoking costs a small gas fee and is signed in your own wallet. Morblet never holds your keys or funds.</p>
      </section>
    </div>
  );
}
