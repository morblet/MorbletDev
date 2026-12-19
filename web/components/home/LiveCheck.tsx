"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { encodeFunctionData, erc20Abi, keccak256, maxUint256, toHex, getAddress } from "viem";
import { RotateCw } from "lucide-react";
import { analyzeWalletRequest, explainSimulation, sortFlags, verdictOf, type Flag, type LinkReport, type Verdict } from "@morblet/core";
import { api } from "@/lib/api";
import { simulateTx } from "@/lib/simulate";
import { LogoMark } from "@/components/Logo";

/** USDC on Base: the token drainer pages ask for most. */
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
/** A public address used as the sender, so no real wallet is involved. */
const TEST_FROM = "0x000000000000000000000000000000000000dEaD";
const WALLET_BRANDS = /metamask|rabby|phantom|coinbase|trust|okx/i;

interface Step {
  key: "site" | "request" | "simulation" | "decision";
  label: string;
  result: string;
  detail?: string;
  verdict: Verdict;
  ms: number;
}

interface Run {
  host: string;
  steps: Step[];
  flags: Flag[];
  verdict: Verdict;
  at: string;
}

const TONE: Record<Verdict, string> = { danger: "text-danger", review: "text-warning", clear: "text-clear" };
const DOT: Record<Verdict, string> = { danger: "bg-danger", review: "bg-warning", clear: "bg-clear" };
const WORD: Record<Verdict, string> = { danger: "Danger", review: "Review", clear: "Nothing unusual" };

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = performance.now();
  const v = await fn();
  return [v, Math.round(performance.now() - t)];
}

/** Runs one full check through the live API: site, request, simulation, decision. */
async function runCheck(): Promise<Run> {
  const [list, msList] = await timed(() => api<{ latest: string[]; sample: string | null; size: number }>("/api/phishing"));
  // Wallet brand names stay off this page, so a listed domain that borrows one is skipped.
  const host = list.sample ?? list.latest.find((d) => !WALLET_BRANDS.test(d)) ?? list.latest[0];
  if (!host) throw new Error("The phishing list came back empty.");
  const origin = `https://${host}`;

  const [link, msLink] = await timed(() => api<LinkReport & { listChecked?: boolean }>(`/api/link?url=${encodeURIComponent(origin)}`));
  const listed = link.flags.some((f) => f.id === "blocklist");

  // The request this kind of page sends: an unlimited USDC approval to an address it controls.
  // The spender is derived from the domain so every run of the same domain is the same request.
  const spender = getAddress(`0x${keccak256(toHex(host)).slice(-40)}`);
  const data = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, maxUint256] });
  const tx = { from: TEST_FROM, to: USDC_BASE, data, value: "0x0", chainId: "0x2105" };
  const t0 = performance.now();
  const analysis = analyzeWalletRequest("eth_sendTransaction", [tx], { walletChainId: "0x2105", origin });
  const msReq = Math.max(1, Math.round(performance.now() - t0));
  const summary = analysis.explanations[0]?.summary ?? analysis.title;

  const [sim, msSim] = await timed(() => simulateTx({ chainId: 8453, from: TEST_FROM, to: USDC_BASE, data }));
  const simText = explainSimulation(sim.sim, { tokens: sim.tokens, nativeSymbol: sim.nativeSymbol, chainId: sim.chainId });

  const flags = sortFlags([...link.flags, ...analysis.flags, ...simText.flags]);
  const verdict = verdictOf(flags);
  return {
    host,
    flags,
    verdict,
    at: sim.at ?? new Date().toISOString(),
    steps: [
      {
        key: "site",
        label: "Site",
        result: listed ? `Listed as phishing (list of ${list.size.toLocaleString("en-US")} domains)` : link.flags[0]?.title ?? "Not a listed phish",
        detail: host,
        verdict: link.verdict,
        ms: msList + msLink,
      },
      { key: "request", label: "Request", result: summary, detail: "eth_sendTransaction · Base", verdict: analysis.verdict, ms: msReq },
      {
        key: "simulation",
        label: "Simulation",
        result: simText.lines[0]?.text ?? simText.title,
        detail: `eth_simulateV1 on Base, from ${TEST_FROM.slice(0, 6)}…${TEST_FROM.slice(-4)}`,
        verdict: simText.verdict,
        ms: msSim,
      },
      { key: "decision", label: "Decision", result: verdict === "danger" ? "Stopped. Reject is preselected." : verdict === "review" ? "Paused for you to look at." : "Handed to your wallet.", verdict, ms: 0 },
    ],
  };
}

/**
 * Hero miniature of the extension's review window, playing one real check against the live API:
 * a domain from the current phishing list, the approval such pages ask for, a simulation on Base,
 * and the decision the engine reaches. Nothing here is pre-recorded.
 */
export function LiveCheck() {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(0);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>[]>([]);

  const reveal = useCallback((r: Run) => {
    timer.current.forEach(clearTimeout);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setShown(r.steps.length);
      return;
    }
    setShown(0);
    timer.current = r.steps.map((_, i) => setTimeout(() => setShown(i + 1), 350 + i * 650));
  }, []);

  const start = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await runCheck();
      setRun(r);
      reveal(r);
    } catch (e) {
      setRun(null);
      setError((e as Error).message || "The live check failed to run.");
    } finally {
      setBusy(false);
    }
  }, [reveal]);

  useEffect(() => {
    // Runs the live check once on mount against the API (an external system); results arrive asynchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void start();
    const t = timer.current;
    return () => t.forEach(clearTimeout);
  }, [start]);

  const final = run && shown >= run.steps.length;

  return (
    <figure className="relative w-full max-w-[460px] justify-self-center lg:justify-self-end" aria-label="A live check running through the Morblet API">
      <div className="absolute -inset-6 -z-10 bg-accent/10 blur-3xl" aria-hidden />
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-line-strong bg-bg shadow-2xl shadow-black/50">
        <div className="flex items-center gap-2 border-b border-line bg-raised px-4 py-3">
          <LogoMark size={16} className="text-accent" />
          <span className="text-sm font-semibold text-text">Morblet</span>
          <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-faint">
            <span className={`size-1.5 rounded-[1px] ${busy ? "animate-pulse bg-accent" : error ? "bg-danger" : "bg-clear"}`} aria-hidden />
            {busy ? "Checking" : error ? "Failed" : "Live"}
          </span>
        </div>

        <div className="px-4 pt-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Request from</p>
          <p className="mt-1 truncate font-mono text-sm text-text">{run?.host ?? (error ? "No result" : "Loading the phishing list…")}</p>
        </div>

        <ol className="mt-3 divide-y divide-line border-y border-line" aria-live="polite">
          {PLACEHOLDER.map((ph, i) => {
            const s: Step | undefined = run?.steps[i];
            const visible = !!s && i < shown;
            return (
              <li key={ph.key} className="grid grid-cols-[22px_1fr_auto] items-start gap-3 px-4 py-3">
                <span className="mt-1 font-mono text-[11px] text-faint">0{i + 1}</span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted">{ph.label}</p>
                  {visible && s ? (
                    <div className="hf-rise">
                      <p className={`mt-1 text-sm leading-5 ${s.key === "decision" ? TONE[s.verdict] + " font-semibold" : "text-text"}`}>{s.result}</p>
                      {s.detail && <p className="mt-0.5 truncate font-mono text-[11px] text-faint">{s.detail}</p>}
                    </div>
                  ) : (
                    <div className="mt-1.5 h-3.5 w-3/4 animate-pulse rounded-[2px] bg-surface-2" aria-hidden />
                  )}
                </div>
                {visible && s ? (
                  <span className={`mt-0.5 inline-flex items-center gap-1.5 font-mono text-[11px] ${TONE[s.verdict]}`}>
                    <span className={`size-1.5 rounded-[1px] ${DOT[s.verdict]}`} aria-hidden />
                    {s.key === "decision" ? WORD[s.verdict] : `${s.ms} ms`}
                  </span>
                ) : (
                  <span />
                )}
              </li>
            );
          })}
        </ol>

        {error && (
          <p className="px-4 pt-3 text-sm text-danger" role="alert">
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2 p-4" aria-hidden>
          <span className={`grid h-9 place-items-center rounded-[var(--radius-ctl)] text-sm font-semibold transition-colors ${final && run?.verdict === "danger" ? "bg-danger text-bg" : "border border-line-strong text-text"}`}>Reject</span>
          <span className="grid h-9 place-items-center rounded-[var(--radius-ctl)] border border-line-strong text-sm font-semibold text-muted">Continue</span>
        </div>
      </div>
      <figcaption className="mt-3 flex items-center justify-between gap-3 text-xs text-faint">
        <span>
          {run ? (
            <>
              Live check, {new Date(run.at).toISOString().slice(11, 19)} UTC. Sender is the public test address 0x…dEaD.
            </>
          ) : (
            "Real calls to the public API: phishing list, decoder, dry run."
          )}
        </span>
        <button type="button" onClick={() => void start()} disabled={busy} className="inline-flex shrink-0 items-center gap-1 text-muted hover:text-text disabled:opacity-50">
          <RotateCw className={`size-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden /> Run again
        </button>
      </figcaption>
    </figure>
  );
}

const PLACEHOLDER: Pick<Step, "key" | "label">[] = [
  { key: "site", label: "Site" },
  { key: "request", label: "Request" },
  { key: "simulation", label: "Simulation" },
  { key: "decision", label: "Decision" },
];
