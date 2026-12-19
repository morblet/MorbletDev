"use client";

import { useEffect, useMemo, useState } from "react";
import { getAddress, isAddress } from "viem";
import { chainById, explorerTx, isLookalike, knownContract, sharedEnds, shortAddress, type Verdict } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { ago } from "@/lib/time";
import { AddressForm, type AddressQuery } from "../AddressForm";
import { AddressChip, ErrorBox, Label, Skeleton, VerdictBanner, inputClass } from "../ui";

interface Lookalike {
  address: string;
  lookalikeOf: string;
  prefix: number;
  suffix: number;
  seenAt: number;
  hash: string;
  zeroValue: boolean;
}

interface Report {
  chainId: number;
  address: string;
  trusted: { address: string; count: number; lastTime: number }[];
  lookalikes: Lookalike[];
  zeroValueTransfers: number;
  transfersChecked: number;
  complete: boolean;
  source: string;
}

/** Highlights the characters a poisoner copied, so the difference in the middle is visible. */
function SplitAddress({ address, prefix, suffix }: { address: string; prefix: number; suffix: number }) {
  const body = address.slice(2);
  const p = Math.min(prefix, body.length);
  const s = Math.min(suffix, body.length - p);
  return (
    <span className="break-all font-mono text-[13px]">
      <span className="text-faint">0x</span>
      <span className="text-warning">{body.slice(0, p)}</span>
      <span className="text-text">{body.slice(p, body.length - s)}</span>
      <span className="text-warning">{body.slice(body.length - s)}</span>
    </span>
  );
}

export function PoisonTool() {
  const [query, setQuery] = useState<AddressQuery | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);

  async function load(q: AddressQuery) {
    setQuery(q);
    setLoading(true);
    setError(null);
    setReport(null);
    try {
      setReport(await api<Report>(`/api/poison?chain=${q.chainId}&address=${q.address}`));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="max-w-2xl">
        <AddressForm onSubmit={load} loading={loading} cta="Check history" />
      </div>
      <div aria-live="polite" className="space-y-6">
        {loading && (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}
        {error && <ErrorBox onRetry={query ? () => void load(query) : undefined}>{error}</ErrorBox>}
        {report && <PoisonReportView r={report} />}
      </div>
    </div>
  );
}

function PoisonReportView({ r }: { r: Report }) {
  const chain = chainById(r.chainId);
  const verdict: Verdict = r.lookalikes.length ? "review" : "clear";
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <VerdictBanner verdict={verdict} title={r.lookalikes.length ? `${r.lookalikes.length} look-alike address${r.lookalikes.length === 1 ? "" : "es"} in your history` : "No look-alike addresses found"}>
          {r.transfersChecked.toLocaleString("en-US")} transfers checked on {chain?.name}
          {!r.complete && " (latest only)"}.{r.zeroValueTransfers > 0 && ` ${r.zeroValueTransfers} zero-value transfers arrived that you never sent.`}
        </VerdictBanner>
        {r.lookalikes.length > 0 && (
          <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-raised">
            {r.lookalikes.map((l) => (
              <li key={l.address} className="space-y-2 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-warning">Fake</span>
                  <span className="text-xs text-faint">
                    {l.zeroValue ? "zero-value transfer" : "transfer"} · {ago(l.seenAt)}
                    {chain && (
                      <>
                        {" · "}
                        <a href={explorerTx(chain, l.hash)} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:text-text hover:underline">
                          tx
                        </a>
                      </>
                    )}
                  </span>
                </div>
                <SplitAddress address={l.address} prefix={l.prefix} suffix={l.suffix} />
                <p className="text-xs text-faint">
                  copies your real contact <span className="font-mono text-muted">{l.lookalikeOf}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-faint">Never copy an address from your transaction history. Use your address book or ask the person again.</p>
      </div>
      <SendCheck r={r} />
    </div>
  );
}

function SendCheck({ r }: { r: Report }) {
  const [to, setTo] = useState("");
  const [delegate, setDelegate] = useState<{ address: string; of: string } | null>(null);

  useEffect(() => {
    const a = to.trim();
    if (!isAddress(a, { strict: false })) return;
    let live = true;
    api<{ delegate?: string | null }>(`/api/contract?chain=${r.chainId}&address=${a}`)
      .then((c) => live && c.delegate && setDelegate({ address: c.delegate, of: `${r.chainId}:${a.toLowerCase()}` }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [to, r.chainId]);
  const check = useMemo(() => {
    const a = to.trim();
    if (!a) return null;
    if (!isAddress(a, { strict: false })) return { verdict: "review" as Verdict, title: "Not a valid address", body: "An EVM address is 0x and 40 hex characters." };
    const low = a.toLowerCase();
    const fake = r.lookalikes.find((l) => l.address.toLowerCase() === low);
    if (delegate && delegate.of === `${r.chainId}:${low}` && !knownContract(delegate.address)) {
      return { verdict: "danger" as Verdict, title: "Runs unknown smart-account code", body: `An EIP-7702 delegation points it at ${shortAddress(delegate.address)}, so anything sent here could be swept on arrival.` };
    }
    if (fake) return { verdict: "danger" as Verdict, title: "This is a planted fake", body: `A copy of ${fake.lookalikeOf}. Send nothing here.` };
    const known = r.trusted.find((t) => t.address.toLowerCase() === low);
    if (known) return { verdict: "clear" as Verdict, title: "You've sent to this address before", body: `${known.count} time${known.count === 1 ? "" : "s"}, last ${ago(known.lastTime)}.` };
    const near = r.trusted.find((t) => isLookalike(t.address, a));
    if (near) {
      const e = sharedEnds(near.address, a);
      return { verdict: "danger" as Verdict, title: "Almost matches someone you pay", body: `Opens with the same ${e.prefix} and ends with the same ${e.suffix} characters as ${getAddress(near.address)}, yet it is another address.` };
    }
    return { verdict: "review" as Verdict, title: "New address", body: "This wallet has never paid it. Confirm it with the owner over a different channel." };
  }, [to, r, delegate]);

  return (
    <div className="min-w-0 space-y-4">
      <div className="rounded-[var(--radius-card)] border border-line bg-raised p-4">
        <Label htmlFor="sendto">Check before you send</Label>
        <input id="sendto" className={`${inputClass} font-mono`} placeholder="Paste the address you're about to send to" value={to} onChange={(e) => setTo(e.target.value)} spellCheck={false} autoComplete="off" />
        {check && (
          <div className="mt-3">
            <VerdictBanner verdict={check.verdict} title={check.title}>
              {check.body}
            </VerdictBanner>
          </div>
        )}
      </div>
      {r.trusted.length > 0 && (
        <div className="rounded-[var(--radius-card)] border border-line">
          <p className="border-b border-line px-4 py-2.5 text-sm font-semibold text-text">Addresses you&apos;ve paid</p>
          <ul className="max-h-80 divide-y divide-line overflow-y-auto">
            {r.trusted.slice(0, 50).map((t) => (
              <li key={t.address} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <AddressChip address={t.address} chainId={r.chainId} />
                <span className="text-xs text-faint">
                  {t.count}× · {ago(t.lastTime)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
