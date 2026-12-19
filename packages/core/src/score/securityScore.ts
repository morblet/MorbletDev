import { knownContract } from "../known";
import type { RatedApproval } from "../health/health";
import type { Severity } from "../types";
import { isUnlimited } from "../util/format";

/**
 * Wallet Security Score: a letter grade for any address from what is open on it right now.
 *
 * The weights are documented in docs/DECISIONS.md ("Wallet Security Score weights"). Change them here
 * and there together. Every point lost names the fix and the tool that makes it.
 */

export type Grade = "A" | "B" | "C" | "D" | "F";

export type FixTool = "wallet" | "address" | "exit";

export interface ScoreItem {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  /** Points taken off the 100 start. */
  points: number;
  fix: { tool: FixTool; label: string };
}

export interface ScoreInput {
  approvals: RatedApproval[];
  /** EIP-7702 delegate contract, if any. */
  delegate: string | null;
  /** Look-alike addresses found in history; null when history could not be read. */
  lookalikes: number | null;
  /** Transaction history was read to the end (false = latest only). */
  historyComplete: boolean;
  /** Approvals whose current state could not be read. */
  unreadable: number;
  chainId: number;
  nowSec: number;
}

export interface SecurityScore {
  grade: Grade;
  points: number;
  items: ScoreItem[];
  /** The grade may be better than reality because part of the data could not be read. */
  partial: boolean;
  partialReasons: string[];
  counts: { approvals: number; risky: number; unlimited: number; old: number };
}

/** Points off per finding and the most a category can take. */
export const SCORE_WEIGHTS = {
  approvalToWallet: { each: 30, max: 60 },
  approvalUnverified: { each: 20, max: 40 },
  unlimitedUnknown: { each: 6, max: 24 },
  oldApproval: { each: 3, max: 12 },
  manyApprovals: { over: 20, points: 5 },
  delegationUnknown: { each: 50, max: 50 },
  lookalikes: { each: 5, max: 15 },
} as const;

/** Lowest points for each grade. Below the D line is F. */
export const GRADE_LINES: { grade: Grade; min: number }[] = [
  { grade: "A", min: 90 },
  { grade: "B", min: 80 },
  { grade: "C", min: 70 },
  { grade: "D", min: 55 },
  { grade: "F", min: 0 },
];

const YEAR = 365 * 86400;

function gradeFor(points: number): Grade {
  return GRADE_LINES.find((g) => points >= g.min)!.grade;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function unlimitedOf(a: RatedApproval): boolean {
  if (a.kind === "nft-all") return true;
  if (a.kind === "nft-single") return false;
  return isUnlimited(a.allowance, a.kind === "permit2" ? 160 : 256);
}

export function securityScore(input: ScoreInput): SecurityScore {
  const W = SCORE_WEIGHTS;
  const live = input.approvals.filter((a) => !(a.kind === "permit2" && a.expiration !== undefined && a.expiration < input.nowSec));
  const items: ScoreItem[] = [];
  const take = (n: number, w: { each: number; max: number }) => Math.min(w.max, n * w.each);

  const toWallet = live.filter((a) => a.spenderType === "eoa");
  const unverified = live.filter((a) => a.spenderType === "contract-unverified" && !knownContract(a.spender, input.chainId));
  const unlimitedUnknown = live.filter((a) => a.spenderType !== "eoa" && a.spenderType !== "contract-unverified" && unlimitedOf(a) && !knownContract(a.spender, input.chainId));
  const old = live.filter((a) => unlimitedOf(a) && a.lastTime !== undefined && input.nowSec - a.lastTime > YEAR);

  if (input.delegate && !knownContract(input.delegate)) {
    items.push({
      id: "delegation-unknown",
      severity: "danger",
      title: "Wallet runs unknown smart-account code",
      detail: `This address is delegated (EIP-7702) to ${input.delegate}, a contract Morblet doesn't recognise. That code can move everything. If you didn't set it, move your funds now.`,
      points: take(1, W.delegationUnknown),
      fix: { tool: "exit", label: "Move funds with Panic Button" },
    });
  }
  if (toWallet.length) {
    items.push({
      id: "approval-to-wallet",
      severity: "danger",
      title: `${plural(toWallet.length, "approval")} to a personal wallet`,
      detail: "A personal wallet can move these tokens at any time. Approvals to wallets are how drainers take tokens.",
      points: take(toWallet.length, W.approvalToWallet),
      fix: { tool: "wallet", label: "Revoke in Wallet Health" },
    });
  }
  if (unverified.length) {
    items.push({
      id: "approval-unverified",
      severity: "danger",
      title: `${plural(unverified.length, "approval")} to unverified contracts`,
      detail: "Nobody can read what these contracts do with your tokens: their source code is not published.",
      points: take(unverified.length, W.approvalUnverified),
      fix: { tool: "wallet", label: "Revoke in Wallet Health" },
    });
  }
  if (unlimitedUnknown.length) {
    items.push({
      id: "unlimited-unknown",
      severity: "warning",
      title: `${plural(unlimitedUnknown.length, "unlimited approval")} to contracts Morblet doesn't recognise`,
      detail: "If one of these contracts is hacked or turns hostile, it can take your whole balance of that token.",
      points: take(unlimitedUnknown.length, W.unlimitedUnknown),
      fix: { tool: "wallet", label: "Review in Wallet Health" },
    });
  }
  if (old.length) {
    items.push({
      id: "old-approvals",
      severity: "warning",
      title: `${plural(old.length, "unlimited approval")} older than a year`,
      detail: "Approvals you set long ago and forgot are still live. Revoke the ones you no longer use.",
      points: take(old.length, W.oldApproval),
      fix: { tool: "wallet", label: "Revoke old approvals" },
    });
  }
  if (live.length > W.manyApprovals.over) {
    items.push({
      id: "many-approvals",
      severity: "info",
      title: `${live.length} open approvals`,
      detail: `More than ${W.manyApprovals.over} open approvals is a lot of contracts trusted with your tokens.`,
      points: W.manyApprovals.points,
      fix: { tool: "wallet", label: "Clean up in Wallet Health" },
    });
  }
  if (input.lookalikes) {
    items.push({
      id: "lookalikes",
      severity: "warning",
      title: `${plural(input.lookalikes, "look-alike address", "look-alike addresses")} in history`,
      detail: "Someone planted addresses that look like ones you use. Never copy an address from your history.",
      points: take(input.lookalikes, W.lookalikes),
      fix: { tool: "address", label: "See them in Poison Guard" },
    });
  }
  if (input.delegate && knownContract(input.delegate)) {
    items.push({
      id: "delegation-known",
      severity: "info",
      title: "Smart account enabled",
      detail: `This wallet runs ${knownContract(input.delegate)!.label}. Make sure you set this yourself.`,
      points: 0,
      fix: { tool: "wallet", label: "See it in Wallet Health" },
    });
  }

  const lost = items.reduce((s, i) => s + i.points, 0);
  const points = Math.max(0, Math.min(100, 100 - lost));
  let grade = gradeFor(points);
  // Any danger finding caps the grade at D: one bad approval is enough to lose a token.
  if (items.some((i) => i.severity === "danger") && (grade === "A" || grade === "B" || grade === "C")) grade = "D";

  const partialReasons: string[] = [];
  if (!input.historyComplete) partialReasons.push("Only the latest transactions could be read, so older approvals may be missing.");
  if (input.unreadable) partialReasons.push(`${plural(input.unreadable, "approval")} couldn't be read from the chain.`);
  if (input.lookalikes === null) partialReasons.push("Token transfer history couldn't be read, so look-alike addresses were not checked.");

  const order: Record<Severity, number> = { danger: 0, warning: 1, info: 2 };
  return {
    grade,
    points,
    items: items.sort((a, b) => order[a.severity] - order[b.severity] || b.points - a.points),
    partial: partialReasons.length > 0,
    partialReasons,
    counts: { approvals: live.length, risky: toWallet.length + unverified.length, unlimited: live.filter(unlimitedOf).length, old: old.length },
  };
}

/** One line for share text and alt text. */
export function scoreLine(s: SecurityScore): string {
  if (!s.items.length) return "No open risks found.";
  const top = s.items.filter((i) => i.severity !== "info");
  if (!top.length) return "No open risks found.";
  return top.map((i) => i.title).slice(0, 2).join(" · ");
}
