"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { useAccount } from "wagmi";
import { isAddress } from "viem";
import { chainById, explain, explainSimulation, unknownSelectors, verdictOf, type DecodedCall, type Explanation } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { simulateTx, txFromInput } from "@/lib/simulate";
import { ChainPicker } from "../ChainPicker";
import { SimulationView, type SimState } from "../SimulationView";
import { AddressChip, Button, ErrorBox, FlagList, Label, Skeleton, VerdictBanner, inputClass } from "../ui";

const SAMPLE_SPENDER = "7a2508b5f8e3c0e3a6f8e2c9f4a1b3d5e6f70812";

const EXAMPLES: { name: string; to?: string; input: string }[] = [
  {
    name: "Unlimited approval",
    to: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    input: `0x095ea7b3000000000000000000000000${SAMPLE_SPENDER}ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff`,
  },
  {
    name: "Permit2 signature",
    input: JSON.stringify(
      {
        domain: { name: "Permit2", chainId: 8453, verifyingContract: "0x000000000022D473030F116dDEE9F6B43aC78BA3" },
        types: {
          PermitSingle: [
            { name: "details", type: "PermitDetails" },
            { name: "spender", type: "address" },
            { name: "sigDeadline", type: "uint256" },
          ],
          PermitDetails: [
            { name: "token", type: "address" },
            { name: "amount", type: "uint160" },
            { name: "expiration", type: "uint48" },
            { name: "nonce", type: "uint48" },
          ],
        },
        primaryType: "PermitSingle",
        message: {
          details: { token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", amount: "1461501637330902918203684832716283019655932542975", expiration: "281474976710655", nonce: "0" },
          spender: `0x${SAMPLE_SPENDER}`,
          sigDeadline: "281474976710655",
        },
      },
      null,
      2,
    ),
  },
  { name: "Blind hash", input: "0x3f2a9c4e8b1d7f6a5c0e9b8d7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f" },
];

interface ContractInfo {
  isContract: boolean;
  label?: string;
  token?: { symbol?: string; decimals?: number } | null;
}

export function DecodeTool() {
  const [input, setInput] = useState("");
  const [to, setTo] = useState("");
  const [chainId, setChainId] = useState(8453);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [result, setResult] = useState<Explanation | null>(null);
  const [toLabel, setToLabel] = useState<string | undefined>(undefined);
  const [from, setFrom] = useState("");
  const [fromTouched, setFromTouched] = useState(false);
  const [sim, setSim] = useState<SimState>({ status: "idle" });
  const { address: connected } = useAccount();

  // The connected wallet fills "Your wallet" until the user types there.
  const fromValue = fromTouched ? from : (connected ?? from);

  const runId = useRef(0);

  async function run(raw: string, target: string, chain: number, sender = fromValue) {
    const id = ++runId.current;
    const live = () => id === runId.current;
    setError(null);
    setNote(null);
    if (!raw.trim()) {
      setResult(null);
      setError("Paste what your wallet is asking you to sign.");
      return;
    }
    const toAddr = target.trim();
    if (toAddr && !isAddress(toAddr, { strict: false })) {
      setError("That contract address is not a valid 0x address.");
      return;
    }
    const senderAddr = sender.trim();
    if (senderAddr && !isAddress(senderAddr, { strict: false })) {
      setError("That wallet address is not a valid 0x address.");
      return;
    }
    setLoading(true);
    setToLabel(undefined);
    setSim({ status: "idle" });
    try {
      // First pass works offline. Then look up what we can and explain again.
      const first = explain(raw, { to: toAddr || undefined, chainId: chain });
      setResult(first);
      const misses: string[] = [];
      const selectors = first.call ? [...unknownSelectors(first.call)].slice(0, 20) : [];
      const effectiveChain = first.chainId && chainById(first.chainId) ? first.chainId : chain;
      void runSimulation(raw, first, toAddr, senderAddr, effectiveChain, live);
      const [sigs, contract] = await Promise.all([
        selectors.length
          ? api<{ signatures: Record<string, string[]> }>(`/api/signatures?s=${selectors.join(",")}`).catch(() => {
              misses.push("function names");
              return null;
            })
          : null,
        toAddr && first.call
          ? api<ContractInfo>(`/api/contract?chain=${effectiveChain}&address=${toAddr}`).catch(() => {
              misses.push("token details");
              return null;
            })
          : null,
      ]);
      if (!live()) return;
      setToLabel(contract?.label ?? (contract && !contract.isContract ? "a personal wallet" : undefined));
      if (sigs || contract?.token) {
        setResult(
          explain(raw, {
            to: toAddr || undefined,
            chainId: chain,
            signatures: sigs?.signatures,
            token: contract?.token ? { symbol: contract.token.symbol, decimals: contract.token.decimals } : undefined,
          }),
        );
      }
      if (misses.length) setNote(`${misses.join(" and ")} could not be fetched just now, so this result is the offline decode.`);
    } catch (e) {
      if (!live()) return;
      setResult(null);
      setError(errorText(e));
    } finally {
      if (live()) setLoading(false);
    }
  }

  async function runSimulation(raw: string, first: Explanation, toAddr: string, sender: string, chain: number, live: () => boolean) {
    if (first.kind !== "calldata" && first.kind !== "transaction") return;
    const tx = txFromInput(raw, { to: toAddr, from: sender });
    if (!tx.to) {
      setSim({ status: "idle", reason: "Fill in the contract it goes to and Morblet will dry-run it on the live chain to show what your wallet gains or loses." });
      return;
    }
    if (!tx.from) {
      setSim({ status: "idle", reason: "Add your wallet address (or connect your wallet) to see what this changes in your balances." });
      return;
    }
    setSim({ status: "loading" });
    try {
      const r = await simulateTx({ ...tx, from: tx.from, chainId: chain });
      if (!live()) return;
      setSim({ status: "done", result: explainSimulation(r.sim, { tokens: r.tokens, nativeSymbol: r.nativeSymbol, chainId: r.chainId }), chainId: r.chainId, at: r.at });
    } catch (e) {
      if (live()) setSim({ status: "error", message: errorText(e) });
    }
  }

  // The verdict covers both the decoded call and what the simulation saw.
  const shown = useMemo(() => {
    if (!result || sim.status !== "done" || !sim.result.flags.length) return result;
    // Skip simulation flags the decoder already raised for the same thing.
    const SAME: Record<string, string> = { "sim-unlimited-approval": "unlimited-approval", "sim-approval-all": "approval-for-all" };
    const have = new Set(result.flags.map((f) => f.id));
    const extra = sim.result.flags.filter((f) => !SAME[f.id] || !have.has(SAME[f.id]!));
    if (!extra.length) return result;
    const flags = [...result.flags, ...extra];
    return { ...result, flags, verdict: verdictOf(flags) };
  }, [result, sim]);

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(input, to, chainId);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <form onSubmit={submit} className="min-w-0 space-y-4" noValidate>
        <div>
          <Label htmlFor="sig" hint="Calldata, EIP-712 JSON, a message or a hash">
            What the wallet shows
          </Label>
          <textarea
            id="sig"
            className={`${inputClass} h-60 resize-y font-mono text-[13px]`}
            placeholder={'0x095ea7b3…  or  {"domain": …, "primaryType": …}'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            spellCheck={false}
          />
        </div>
        <div>
          <Label htmlFor="to" hint="Optional, for calldata">
            Contract it&apos;s sent to
          </Label>
          <input id="to" className={`${inputClass} font-mono`} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} spellCheck={false} autoComplete="off" />
        </div>
        <div>
          <Label htmlFor="from" hint="Optional, to simulate">
            Your wallet
          </Label>
          <input
            id="from"
            className={`${inputClass} font-mono`}
            placeholder="0x…"
            value={fromValue}
            onChange={(e) => {
              setFrom(e.target.value);
              setFromTouched(true);
            }}
            spellCheck={false}
            autoComplete="off"
          />
        </div>
        <div>
          <Label>Chain</Label>
          <ChainPicker value={chainId} onChange={setChainId} />
        </div>
        <Button type="submit" loading={loading} className="w-full sm:w-auto">
          Explain
        </Button>
        <div className="flex flex-wrap items-center gap-2 pt-2 text-sm">
          <span className="text-faint">Try:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex.name}
              type="button"
              className="rounded-[var(--radius-ctl)] border border-line px-2 py-1 text-muted transition-colors hover:border-line-strong hover:text-text"
              onClick={() => {
                setInput(ex.input);
                setTo(ex.to ?? "");
                setChainId(8453);
                void run(ex.input, ex.to ?? "", 8453);
              }}
            >
              {ex.name}
            </button>
          ))}
        </div>
      </form>

      <div aria-live="polite" className="min-w-0 space-y-4">
        {error && <ErrorBox>{error}</ErrorBox>}
        {note && <p className="rounded-[var(--radius-ctl)] border border-line px-3 py-2 text-sm text-muted">{note}</p>}
        {loading && !result && <Skeleton className="h-40 w-full" />}
        {shown && <ExplanationView e={shown} sim={sim} toLabel={toLabel} chainId={shown.chainId && chainById(shown.chainId) ? shown.chainId : chainId} />}
        {!result && !error && !loading && (
          <div className="rounded-[var(--radius-card)] border border-line bg-raised p-6 text-sm text-muted">
            <p className="font-semibold text-text">Paste it, then read it</p>
            <p className="mt-2">Grab the data from the details or hex tab in your wallet. Decoding happens inside this tab; the only lookups are names for unknown functions and token details. Add your wallet address and transactions also get a dry run on the live chain showing your balance changes.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function ExplanationView({ e, chainId, toLabel, sim }: { e: Explanation; chainId: number; toLabel?: string; sim: SimState }) {
  return (
    <div className="space-y-4">
      <VerdictBanner verdict={e.verdict} title={e.title}>
        {e.summary}
      </VerdictBanner>
      <SimulationView state={sim} />
      {e.points.length > 0 && (
        <ul className="space-y-1.5 text-sm text-muted">
          {e.points.map((p, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-2 size-1 shrink-0 rounded-[1px] bg-accent" aria-hidden />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      )}
      <FlagList flags={e.flags} />
      {e.counterparties.length > 0 && (
        <div className="rounded-[var(--radius-card)] border border-line bg-raised">
          <p className="border-b border-line px-4 py-2.5 text-sm font-semibold text-text">Who gets power or funds</p>
          <ul className="divide-y divide-line">
            {e.counterparties.map((c, i) => (
              <li key={`${c.address}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <span className="text-muted">{c.role}</span>
                <AddressChip address={c.address} chainId={chainId} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {e.call && <CallTree call={e.call} chainId={chainId} rootLabel={toLabel} />}
      {e.fields.length > 0 && !e.call && (
        <dl className="overflow-hidden rounded-[var(--radius-card)] border border-line">
          {e.fields.map((f, i) => (
            <div key={`${f.label}-${i}`} className="grid gap-1 border-b border-line px-4 py-2.5 text-sm last:border-b-0 sm:grid-cols-[160px_1fr]">
              <dt className="text-faint">{f.label}</dt>
              <dd className="break-all font-mono text-[13px] text-text">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {e.hash && e.kind !== "hash" && (
        <p className="break-all text-xs text-faint">
          Signing hash <span className="font-mono text-muted">{e.hash}</span>
        </p>
      )}
    </div>
  );
}

function CallTree({ call, chainId, depth = 0, rootLabel }: { call: DecodedCall; chainId: number; depth?: number; rootLabel?: string }) {
  return (
    <div className={depth ? "border-l border-line pl-4" : "rounded-[var(--radius-card)] border border-line bg-raised p-4"}>
      <p className="break-all font-mono text-[13px] text-text">{call.signature ?? call.functionName ?? call.selector}</p>
      {call.guesses && call.guesses.length > 0 && !call.functionName && (
        <p className="mt-1 text-xs text-warning">Name from a public database, not verified: {call.guesses.join(", ")}</p>
      )}
      {call.to && (
        <p className="mt-1 text-xs text-faint">
          on <AddressChip address={call.to} chainId={chainId} label={call.toLabel ?? (depth === 0 ? rootLabel : undefined)} />
        </p>
      )}
      {call.args.length > 0 && (
        <dl className="mt-3 space-y-1 text-[13px]">
          {call.args.map((a, i) => (
            <div key={`${a.name}-${i}`} className="grid gap-x-3 sm:grid-cols-[140px_1fr]">
              <dt className="text-faint">
                {a.name || `arg${i}`} <span className="text-[11px]">{a.type}</span>
              </dt>
              <dd className="break-all font-mono text-muted">{a.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {call.nested.length > 0 && (
        <div className="mt-4 space-y-4">
          {call.nested.map((n, i) => (
            <CallTree key={i} call={n} chainId={chainId} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}
