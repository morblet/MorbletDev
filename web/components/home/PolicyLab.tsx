"use client";

import { useMemo, useState } from "react";
import { encodeFunctionData, erc20Abi, maxUint256, parseEther, type Hex } from "viem";
import { DEFAULT_POLICY, evaluateTx, formatAmount, utcDay, type Decision, type TxRequest, type WardenPolicy } from "@morblet/core";

const BASE = 8453;
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const TEAM = "0x4F2a3c1D5b6E7f8091a2B3c4D5e6F708192a3B4c";
const ROUTER = "0x1111111254EEB25477B68fb85Ed929f73A960582";

interface AgentRequest {
  id: string;
  label: string;
  tx: TxRequest;
}

/** What an agent typically asks for in one session. The engine below is the one Warden runs. */
const QUEUE: AgentRequest[] = [
  { id: "a", label: "Tip 0.004 ETH to the shared team wallet", tx: { chainId: BASE, to: TEAM, value: parseEther("0.004") } },
  { id: "b", label: "Tip 0.008 ETH to the shared team wallet", tx: { chainId: BASE, to: TEAM, value: parseEther("0.008") } },
  { id: "c", label: "Move 0.03 ETH to the shared team wallet", tx: { chainId: BASE, to: TEAM, value: parseEther("0.03") } },
  { id: "d", label: "Pay 0.002 ETH to a stranger address", tx: { chainId: BASE, to: "0x9a3f000000000000000000000000000000077c1a", value: parseEther("0.002") } },
  {
    id: "e",
    label: "Grant a swap router unlimited USDC",
    tx: { chainId: BASE, to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [ROUTER, maxUint256] }) as Hex },
  },
  { id: "f", label: "Spend 0.001 ETH over on Arbitrum", tx: { chainId: 42161, to: TEAM, value: parseEther("0.001") } },
];

const CHIP: Record<Decision, { text: string; cls: string }> = {
  allow: { text: "Signed", cls: "border-clear/40 bg-clear-bg text-clear" },
  ask: { text: "Held for you", cls: "border-warning/40 bg-warning-bg text-warning" },
  deny: { text: "Refused", cls: "border-danger/40 bg-danger-bg text-danger" },
};

function Slider({ id, label, value, min, max, step, onChange }: { id: string; label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm text-muted">
          {label}
        </label>
        <span className="font-mono text-sm text-text tabular">{value.toFixed(3)} ETH</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full accent-[var(--accent)]" />
    </div>
  );
}

/**
 * Interactive explainer: change the limits and watch Warden's real policy engine (evaluateTx from
 * @morblet/core) decide a queue of agent requests. Spend counts only what was signed.
 */
export function PolicyLab() {
  const [perTx, setPerTx] = useState(0.01);
  const [perDay, setPerDay] = useState(0.05);
  const [approvals, setApprovals] = useState<"ask" | "deny">("ask");

  const rows = useMemo(() => {
    const policy: WardenPolicy = {
      ...DEFAULT_POLICY,
      chains: [BASE],
      maxNativePerTx: parseEther(perTx.toFixed(3)).toString(),
      maxNativePerDay: parseEther(perDay.toFixed(3)).toString(),
      allowRecipients: [TEAM],
      approvals,
    };
    const now = new Date();
    const out: ((typeof QUEUE)[number] & { decision: ReturnType<typeof evaluateTx>["decision"]; reason: string | undefined; spent: bigint })[] = [];
    for (const r of QUEUE) {
      const before = out.at(-1)?.spent ?? 0n;
      const res = evaluateTx(policy, r.tx, { day: utcDay(now), nativeSpent: before }, now);
      const spent = res.decision === "allow" ? before + (r.tx.value ?? 0n) : before;
      out.push({ ...r, decision: res.decision, reason: res.reasons[0], spent });
    }
    return out;
  }, [perTx, perDay, approvals]);

  const signed = rows.filter((r) => r.decision === "allow").length;
  const total = rows.at(-1)?.spent ?? 0n;

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <div className="space-y-6 rounded-[var(--radius-card)] border border-line bg-bg p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Your policy</p>
        <Slider id="lab-tx" label="Per transaction" value={perTx} min={0.001} max={0.05} step={0.001} onChange={setPerTx} />
        <Slider id="lab-day" label="Per day" value={perDay} min={0.005} max={0.2} step={0.005} onChange={setPerDay} />
        <fieldset>
          <legend className="text-sm text-muted">Token approvals</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {(["ask", "deny"] as const).map((v) => (
              <label key={v} className={`cursor-pointer rounded-[var(--radius-ctl)] border px-3 py-2 text-center text-sm ${approvals === v ? "border-accent bg-accent/10 text-text" : "border-line text-muted hover:text-text"}`}>
                <input type="radio" name="lab-approvals" value={v} checked={approvals === v} onChange={() => setApprovals(v)} className="sr-only" />
                {v === "ask" ? "Ask me" : "Refuse"}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="border-t border-line pt-4 text-sm text-muted">
          <p>
            Allowed when <span className="font-mono text-text">value ≤ per tx</span> and <span className="font-mono text-text">today + value ≤ per day</span>, sent to an address on your list, on a chain on your list.
          </p>
          <p className="mt-3">
            <span className="font-mono text-2xl text-text tabular">{signed}</span> of {rows.length} went through · <span className="font-mono text-text">{formatAmount(total, 18)} ETH</span> spent
          </p>
        </div>
      </div>

      <ol className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-bg" aria-live="polite">
        {rows.map((r, i) => (
          <li key={r.id} className="grid grid-cols-[28px_1fr_auto] items-start gap-3 px-4 py-3.5">
            <span className="mt-0.5 font-mono text-xs text-faint">0{i + 1}</span>
            <div className="min-w-0">
              <p className="text-sm text-text">{r.label}</p>
              <p className="mt-0.5 text-xs leading-5 text-faint">{r.reason ?? `Within budget. Spent today: ${formatAmount(r.spent, 18)} ETH.`}</p>
            </div>
            <span className={`rounded-[2px] border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${CHIP[r.decision].cls}`}>{CHIP[r.decision].text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
