"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { CHAINS, chainById, type ProtectVerdict } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { ChainLogo } from "../ChainLogo";
import { ChainPicker } from "../ChainPicker";
import { AddressChip, Button, CopyButton, ErrorBox, Label, VerdictBanner, inputClass } from "../ui";

interface CheckResponse {
  chainId: number;
  hash: string;
  from: string;
  to: string | null;
  value: string;
  nonce: number;
  type: string;
  verdict: ProtectVerdict;
}

const STEPS = [
  "In your wallet, open the network settings and choose your network, or add it by hand.",
  "Swap its RPC URL for the Protect URL of that chain and leave chain ID, symbol and explorer alone.",
  "Save it and make it the default RPC for that network.",
  "Use the wallet normally. Anything Protect stops fails with “Morblet Protect blocked this transaction” plus the reason.",
];

export function ProtectSetup({ siteUrl }: { siteUrl: string }) {
  const host = siteUrl.replace(/\/$/, "");
  return (
    <div className="space-y-12">
      <section>
        <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Your RPC URL</h2>
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line">
          {CHAINS.map((c) => {
            const url = `${host}/rpc/${c.key}`;
            return (
              <li key={c.id} className="grid gap-2 bg-raised px-4 py-3 sm:grid-cols-[180px_1fr_auto] sm:items-center">
                <span className="flex items-center gap-2 text-sm text-text">
                  <ChainLogo chainId={c.id} size={18} /> {c.name}
                </span>
                <code className="min-w-0 break-all font-mono text-[13px] text-text">{url}</code>
                <span className="flex items-center gap-3 text-xs text-faint">
                  Chain ID <span className="font-mono text-muted">{c.id}</span> · {c.viem.nativeCurrency.symbol}
                  <CopyButton value={url} label="Copy RPC URL" />
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="grid gap-8 lg:grid-cols-2">
        <div>
          <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Set it up in two minutes</h2>
          <ol className="mt-3 space-y-2">
            {STEPS.map((s, i) => (
              <li key={s} className="flex gap-3 rounded-[var(--radius-ctl)] border border-line bg-raised px-4 py-3 text-sm text-text">
                <span className="font-mono text-xs text-accent">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Screened for</h2>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            <li className="rounded-[var(--radius-ctl)] border border-line bg-raised px-4 py-3"><span className="font-semibold text-text">Simulation.</span> Each transaction is replayed on today&apos;s chain state, and the approvals and assets it would move come from that replay.</li>
            <li className="rounded-[var(--radius-ctl)] border border-line bg-raised px-4 py-3"><span className="font-semibold text-text">Scam addresses.</span> Each address involved goes against the open ScamSniffer list.</li>
            <li className="rounded-[var(--radius-ctl)] border border-line bg-raised px-4 py-3"><span className="font-semibold text-text">Warden rules.</span> Approvals to personal wallets, unknown EIP-7702 code, buried batch steps and every other red flag Warden refuses.</li>
            <li className="rounded-[var(--radius-ctl)] border border-line bg-raised px-4 py-3"><span className="font-semibold text-text">What it can&apos;t see.</span> Permits and orders are signed off-chain and never touch an RPC; the <Link href="/extension" className="text-accent hover:text-accent-strong">browser extension</Link> covers them.</li>
          </ul>
        </div>
      </section>

      <TestBox />
    </div>
  );
}

function TestBox() {
  const [chainId, setChainId] = useState(8453);
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const m = useMutation({ mutationFn: (body: { chainId: number; raw: string }) => api<CheckResponse>("/api/protect/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, 0) });

  function submit(e: FormEvent) {
    e.preventDefault();
    const v = raw.trim();
    if (!/^0x[0-9a-fA-F]+$/.test(v)) {
      setError("Paste a signed transaction as 0x hex.");
      return;
    }
    setError(null);
    m.mutate({ chainId, raw: v });
  }

  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-raised p-5">
      <h2 className="text-lg font-semibold text-text">Try it without sending</h2>
      <p className="mt-1 text-sm text-muted">Paste a signed raw transaction. Protect runs every check and shows its answer. Nothing is broadcast.</p>
      <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
        <div>
          <Label>Chain</Label>
          <ChainPicker value={chainId} onChange={setChainId} />
        </div>
        <div>
          <Label htmlFor="raw-tx">Signed transaction</Label>
          <textarea id="raw-tx" rows={4} className={`${inputClass} font-mono text-xs`} placeholder="0x02f8…" value={raw} spellCheck={false} onChange={(e) => setRaw(e.target.value)} aria-invalid={!!error} />
          {error && <p className="mt-1.5 text-sm text-danger">{error}</p>}
        </div>
        <Button type="submit" loading={m.isPending}>
          Check transaction
        </Button>
      </form>
      <div className="mt-5" aria-live="polite">
        {m.error && <ErrorBox>{errorText(m.error)}</ErrorBox>}
        {m.data && (
          <div className="hf-rise space-y-3">
            <VerdictBanner verdict={m.data.verdict.decision === "block" ? "danger" : "clear"} title={m.data.verdict.decision === "block" ? "Protect would refuse this transaction" : "Protect would forward this transaction"}>
              {m.data.verdict.summary}
            </VerdictBanner>
            {m.data.verdict.reasons.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-text">
                {m.data.verdict.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-faint">
              From <AddressChip address={m.data.from} chainId={m.data.chainId} /> · nonce {m.data.nonce} · {chainById(m.data.chainId)?.name}
            </p>
            {m.data.verdict.notes.length > 0 && (
              <ul className="space-y-0.5 text-xs text-muted">
                {m.data.verdict.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
