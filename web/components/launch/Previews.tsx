import { CHAINS, GRADE_LINES, SCORE_WEIGHTS, badgeSvg } from "@morblet/core";
import { AlertOctagon, ArrowDown, Check, Signature, Wallet } from "lucide-react";
import { ChainLogo } from "../ChainLogo";
import { site } from "@/lib/config";
import { BADGE } from "@/lib/tokens";
import watch from "@/lib/skill-watch.json";

/** Static previews for the Coming soon pages. Each is drawn from the real feature: no sample numbers. */

const row = "flex items-center gap-3 rounded-[var(--radius-ctl)] border border-line bg-surface px-3 py-2.5 text-sm";

export function AutopsyPreview() {
  const steps = [
    { icon: Signature, title: "The door", text: "Which approval, permit or EIP-712 signature let the drain happen, with its date." },
    { icon: AlertOctagon, title: "The drain", text: "Each token that left, the transaction that took it, in time order." },
    { icon: ArrowDown, title: "The trail", text: "Who received it, where it went next and the final collecting address." },
    { icon: Wallet, title: "The bill", text: "Loss per token, priced in USD when a price is known." },
  ];
  return (
    <div>
      <ol className="relative space-y-2 before:absolute before:bottom-4 before:left-[19px] before:top-4 before:w-px before:bg-line-strong">
        {steps.map((s) => (
          <li key={s.title} className="relative flex gap-3">
            <span className="z-10 grid size-10 shrink-0 place-items-center rounded-[var(--radius-ctl)] border border-line-strong bg-surface-2">
              <s.icon className="size-4 text-accent" aria-hidden />
            </span>
            <span className="pt-0.5">
              <span className="block text-sm font-semibold text-text">{s.title}</span>
              <span className="block text-sm text-muted">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <ChainRow label="Reads" />
    </div>
  );
}

function ChainRow({ label }: { label: string }) {
  return (
    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-xs text-faint">
      <span className="font-mono uppercase tracking-[0.12em]">{label}</span>
      {CHAINS.map((c) => (
        <span key={c.id} className="inline-flex items-center gap-1.5 text-muted">
          <ChainLogo chainId={c.id} size={14} /> {c.short}
        </span>
      ))}
    </div>
  );
}

export function ScorePreview() {
  const W = SCORE_WEIGHTS;
  const lines = [
    ["Approval held by a plain wallet", `−${W.approvalToWallet.each} each`],
    ["Unknown EIP-7702 code", `−${W.delegationUnknown.each}`],
    ["Approval held by an unverified contract", `−${W.approvalUnverified.each} each`],
    ["Unlimited approval, unknown contract", `−${W.unlimitedUnknown.each} each`],
    ["Look-alike address in history", `−${W.lookalikes.each} each`],
    ["Unlimited approval past its first birthday", `−${W.oldApproval.each} each`],
  ];
  return (
    <div>
      <div className="grid grid-cols-5 gap-1.5">
        {GRADE_LINES.map((g, i) => (
          <div key={g.grade} className={`rounded-[var(--radius-ctl)] border px-2 py-3 text-center ${i === 0 ? "border-clear/50 bg-clear-bg" : i === 4 ? "border-danger/50 bg-danger-bg" : "border-line bg-surface"}`}>
            <span className={`pc-display block text-4xl ${i === 0 ? "text-clear" : i === 4 ? "text-danger" : "text-text"}`}>{g.grade}</span>
            <span className="font-mono text-[11px] text-faint">{g.min ? `${g.min}+` : `<${GRADE_LINES[3]!.min}`}</span>
          </div>
        ))}
      </div>
      <ul className="mt-4 space-y-1.5">
        {lines.map(([k, v]) => (
          <li key={k} className={`${row} justify-between`}>
            <span className="text-text">{k}</span>
            <span className="shrink-0 font-mono text-xs text-danger">{v}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-faint">Begins at 100. Each line points to its fix in Wallet Health or Poison Guard.</p>
    </div>
  );
}

export function ProtectPreview() {
  const host = site.url.replace(/\/$/, "");
  const checks = ["Dry run before forwarding", "Scam address list (ScamSniffer)", "Warden danger rules", "EIP-7702 code being installed"];
  return (
    <div>
      <ul className="space-y-1.5">
        {CHAINS.map((c) => (
          <li key={c.id} className={row}>
            <ChainLogo chainId={c.id} size={16} />
            <span className="w-20 shrink-0 text-muted">{c.short}</span>
            <code className="min-w-0 truncate font-mono text-xs text-text">{`${host}/rpc/${c.key}`}</code>
          </li>
        ))}
      </ul>
      <ul className="mt-4 grid gap-1.5 sm:grid-cols-2">
        {checks.map((c) => (
          <li key={c} className="flex items-center gap-2 text-sm text-muted">
            <Check className="size-3.5 shrink-0 text-clear" aria-hidden /> {c}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WatchPreview() {
  const svg = badgeSvg("clear", BADGE);
  return (
    <div>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {watch.entries.map((e) => (
          <li key={e.id} className={`${row} justify-between`}>
            <span className="min-w-0 truncate text-text">{e.name}</span>
            <span className="shrink-0 font-mono text-[11px] uppercase tracking-wider text-faint">{e.kind === "mcp" ? "MCP" : "Skill"}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-faint">Badge style</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} alt="Badge style: scanned by Morblet" height={20} />
      </div>
    </div>
  );
}

