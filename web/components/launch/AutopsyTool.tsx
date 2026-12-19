"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ExternalLink, Info } from "lucide-react";
import { chainById, explorerTx, type AutopsyEvent, type AutopsyReport } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { ago } from "@/lib/time";
import { ChainPicker } from "../ChainPicker";
import { AddressChip, Button, ErrorBox, Label, SeverityTag, Skeleton, VerdictBanner, inputClass } from "../ui";
import { ShareBar } from "./ShareBar";

export interface AutopsyResponse extends AutopsyReport {
  target: string;
  targetKind: "address" | "tx";
  nativeSymbol: string;
  source: string;
  historyComplete: boolean;
  forwardsRead: number;
  checkedAt: number;
}

interface Query {
  chainId: number;
  target: string;
}

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 100 ? 2 : 0 });
const when = (sec: number) => new Date(sec * 1000).toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function validTarget(v: string): boolean {
  const t = v.trim();
  return /^0x[0-9a-fA-F]{40}$/.test(t) || /^0x[0-9a-fA-F]{64}$/.test(t);
}

export function AutopsyTool({ initial }: { initial?: Query }) {
  const [query, setQuery] = useState<Query | null>(initial ?? null);
  const [chainId, setChainId] = useState(initial?.chainId ?? 1);
  const [target, setTarget] = useState(initial?.target ?? "");
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["autopsy", query?.chainId, query?.target.toLowerCase()],
    queryFn: () => api<AutopsyResponse>(`/api/autopsy?chain=${query!.chainId}&target=${encodeURIComponent(query!.target)}`, undefined, 1),
    enabled: !!query,
    retry: false,
    staleTime: 5 * 60_000,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!validTarget(target)) {
      setError("Expected a wallet address (0x and 40 characters) or a transaction hash (0x and 64 characters).");
      return;
    }
    setError(null);
    setQuery({ chainId, target: target.trim() });
  }

  return (
    <div className="space-y-8">
      {!initial && (
        <form onSubmit={submit} className="max-w-2xl space-y-4" noValidate>
          <div>
            <Label>Chain</Label>
            <ChainPicker value={chainId} onChange={setChainId} />
          </div>
          <div>
            <Label htmlFor="autopsy-target" hint="Read-only. No wallet needed">
              Drained wallet or transaction hash
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input id="autopsy-target" className={`${inputClass} font-mono`} placeholder="0x…" value={target} spellCheck={false} autoComplete="off" aria-invalid={!!error} aria-describedby={error ? "autopsy-err" : undefined} onChange={(e) => setTarget(e.target.value)} />
              <Button type="submit" loading={q.isFetching} className="shrink-0 sm:w-44">
                Run the autopsy
              </Button>
            </div>
            {error && (
              <p id="autopsy-err" className="mt-1.5 text-sm text-danger">
                {error}
              </p>
            )}
          </div>
        </form>
      )}
      <div aria-live="polite">
        {q.isFetching && (
          <div className="space-y-3">
            <p className="text-sm text-muted">Going through the history, the transactions that took tokens and where those tokens went next. Give it up to a minute.</p>
            <Skeleton className="h-20" />
            <Skeleton className="h-40" />
            <Skeleton className="h-32" />
          </div>
        )}
        {!q.isFetching && q.error && <ErrorBox onRetry={() => q.refetch()}>{errorText(q.error)}</ErrorBox>}
        {!q.isFetching && q.data && <AutopsyView r={q.data} />}
      </div>
    </div>
  );
}

function TxLink({ chainId, hash }: { chainId: number; hash: string }) {
  if (!hash) return null;
  return (
    <a href={explorerTx(chainById(chainId)!, hash)} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-mono text-xs text-faint hover:text-text">
      {hash.slice(0, 10)}… <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

const KIND_LABEL: Record<AutopsyEvent["kind"], string> = { approval: "Door opened", permit: "Permit used", delegation: "Smart-account code", drain: "Taken", "self-send": "Sent by key", "native-out": "Sent by key" };

function AutopsyView({ r }: { r: AutopsyResponse }) {
  const chain = chainById(r.chainId)!;
  const share = `/autopsy/${chain.key}/${r.target}`;
  if (!r.found) {
    return (
      <div className="hf-rise space-y-4">
        <VerdictBanner verdict="clear" title="No drain found in what was read">
          {r.causeText}
        </VerdictBanner>
        <p className="text-xs text-faint">
          Wallet <AddressChip address={r.victim} chainId={r.chainId} /> · history from {r.source}
          {r.historyComplete ? "" : " (latest only)"}
        </p>
      </div>
    );
  }
  const priced = r.losses.filter((l) => l.usd !== null).length;
  return (
    <div className="hf-rise space-y-8">
      <VerdictBanner verdict="danger" title={r.totalUsd !== null ? `${usd(r.totalUsd)}${r.usdComplete ? "" : "+"} lost` : `${r.losses.length} asset${r.losses.length === 1 ? "" : "s"} lost`}>
        {r.causeText}
      </VerdictBanner>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Wallet <AddressChip address={r.victim} chainId={r.chainId} /> on {chain.name}
          {r.window && <> · {r.window.start === r.window.end ? when(r.window.start) : `${when(r.window.start)} to ${when(r.window.end)}`}</>}
        </p>
        <ShareBar path={share} text={`Drain Autopsy on ${chain.name}: ${r.causeText}`} />
      </div>

      {r.door && (
        <section className="rounded-[var(--radius-card)] border border-danger/50 bg-danger-bg p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-danger">How they got in</p>
          <p className="mt-2 text-lg font-semibold text-text">{r.door.title}</p>
          <p className="mt-1 text-sm text-muted">{r.door.detail}</p>
          <p className="mt-2 flex flex-wrap items-center gap-3 text-xs text-faint">
            <span>{when(r.door.time)}</span>
            <TxLink chainId={r.chainId} hash={r.door.hash} />
          </p>
        </section>
      )}

      <section>
        <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Timeline</h2>
        <ol className="mt-3 divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line">
          {r.events.map((e, i) => (
            <li key={`${e.hash}-${i}`} className="grid gap-2 bg-raised px-4 py-3 sm:grid-cols-[150px_1fr]">
              <div className="flex items-center gap-2 sm:flex-col sm:items-start sm:gap-1">
                <SeverityTag severity={e.severity} />
                <span className="font-mono text-[11px] text-faint">{when(e.time)}</span>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text">
                  <span className="mr-2 font-mono text-[11px] font-normal uppercase tracking-wider text-muted">{KIND_LABEL[e.kind]}</span>
                  {e.title}
                </p>
                <p className="mt-0.5 break-words text-sm text-muted">{e.detail}</p>
                <div className="mt-1">
                  <TxLink chainId={r.chainId} hash={e.hash} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">What was lost</h2>
          <table className="mt-3 w-full overflow-hidden rounded-[var(--radius-card)] border border-line text-sm">
            <thead className="bg-surface text-left text-xs text-faint">
              <tr>
                <th className="px-3 py-2 font-medium">Asset</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="px-3 py-2 text-right font-medium">USD now</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-raised">
              {r.losses.map((l) => (
                <tr key={l.token}>
                  <td className="px-3 py-2 text-text">
                    {l.symbol}
                    {!l.taken && <span className="ml-2 text-xs text-faint">sent by key</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs text-text">{l.amount}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs text-muted">{l.usd !== null ? usd(l.usd) : "no price"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-faint">
            USD at today&apos;s DefiLlama price{priced < r.losses.length ? `; ${r.losses.length - priced} asset${r.losses.length - priced === 1 ? " has" : "s have"} no price` : ""}.
          </p>
        </section>

        <section>
          <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Where it went</h2>
          <ul className="mt-3 space-y-1.5">
            {r.flow.slice(0, 12).map((f, i) => (
              <li key={`${f.from}-${f.to}-${i}`} className="flex flex-wrap items-center gap-2 rounded-[var(--radius-ctl)] border border-line bg-raised px-3 py-2 text-sm">
                <span className="font-mono text-[11px] text-accent">Hop {f.hop}</span>
                <AddressChip address={f.from} chainId={r.chainId} />
                <ArrowRight className="size-3.5 text-faint" aria-hidden />
                <AddressChip address={f.to} chainId={r.chainId} />
                <span className="text-xs text-faint">
                  {f.transfers} transfer{f.transfers === 1 ? "" : "s"}
                  {f.tokens.length ? ` · ${f.tokens.slice(0, 3).join(", ")}` : ""}
                </span>
              </li>
            ))}
          </ul>
          {r.collectors.length > 0 && (
            <p className="mt-3 text-sm text-muted">
              Most funds ended at <AddressChip address={r.collectors[0]!.address} chainId={r.chainId} />. Report it to the exchange or the chain&apos;s explorer if it is an exchange deposit address.
            </p>
          )}
        </section>
      </div>

      <div className="flex gap-2 rounded-[var(--radius-card)] border border-line bg-raised px-4 py-3 text-xs text-muted">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>
          Read from {r.source}{r.historyComplete ? "" : " (latest transactions only)"} and the chain&apos;s RPC; onward transfers of {r.forwardsRead} address{r.forwardsRead === 1 ? "" : "es"} followed. Checked {ago(Math.floor(r.checkedAt / 1000))}. If the wallet still holds anything, move it now with Panic Button.
        </span>
      </div>
    </div>
  );
}
