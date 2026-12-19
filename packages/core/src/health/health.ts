import { knownContract } from "../known";
import type { Flag, Severity } from "../types";
import { isUnlimited } from "../util/format";

export const TOPIC_APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
export const TOPIC_APPROVAL_FOR_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
/** Permit2 Approval(owner, token, spender, amount, expiration). */
export const TOPIC_PERMIT2_APPROVAL = "0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b";

export interface RawLog {
  address: string;
  topics: (string | null)[];
  data: string;
  blockNumber?: string;
  timeStamp?: string;
  transactionHash?: string;
}

export type ApprovalKind = "erc20" | "nft-all" | "nft-single" | "permit2";

export interface ApprovalCandidate {
  kind: ApprovalKind;
  token: string;
  spender: string;
  /** NFT token id for single NFT approvals. */
  tokenId?: string;
  lastBlock: number;
  lastTime?: number;
  txHash?: string;
}

export function topicAddress(t: string | undefined): string {
  return t ? `0x${t.slice(-40)}`.toLowerCase() : "";
}

export function ownerTopic(owner: string): string {
  return `0x${owner.toLowerCase().replace(/^0x/, "").padStart(64, "0")}`;
}

function num(v: string | undefined): number {
  if (!v) return 0;
  return v.startsWith("0x") ? parseInt(v, 16) : parseInt(v, 10);
}

/** Collapses approval logs into the latest event per (kind, token, spender). */
export function collectApprovals(logs: RawLog[]): ApprovalCandidate[] {
  const map = new Map<string, ApprovalCandidate>();
  for (const raw of logs) {
    // Blockscout pads `topics` to four entries with null.
    const l = { ...raw, topics: (raw.topics ?? []).filter((t): t is string => typeof t === "string" && t.length > 0) };
    const t0 = l.topics[0]?.toLowerCase();
    let c: ApprovalCandidate | null = null;
    if (t0 === TOPIC_APPROVAL && l.topics.length === 3) {
      c = { kind: "erc20", token: l.address.toLowerCase(), spender: topicAddress(l.topics[2]), lastBlock: num(l.blockNumber) };
    } else if (t0 === TOPIC_APPROVAL && l.topics.length === 4) {
      c = { kind: "nft-single", token: l.address.toLowerCase(), spender: topicAddress(l.topics[2]), tokenId: BigInt(l.topics[3]!).toString(), lastBlock: num(l.blockNumber) };
    } else if (t0 === TOPIC_APPROVAL_FOR_ALL) {
      c = { kind: "nft-all", token: l.address.toLowerCase(), spender: topicAddress(l.topics[2]), lastBlock: num(l.blockNumber) };
    } else if (t0 === TOPIC_PERMIT2_APPROVAL) {
      c = { kind: "permit2", token: topicAddress(l.topics[2]), spender: topicAddress(l.topics[3]), lastBlock: num(l.blockNumber) };
    }
    if (!c) continue;
    if (c.spender === "0x0000000000000000000000000000000000000000") continue;
    c.lastTime = l.timeStamp ? num(l.timeStamp) : undefined;
    c.txHash = l.transactionHash;
    const key = `${c.kind}:${c.token}:${c.spender}:${c.tokenId ?? ""}`;
    const prev = map.get(key);
    if (!prev || prev.lastBlock <= c.lastBlock) map.set(key, c);
  }
  return [...map.values()];
}

export type SpenderType = "eoa" | "contract-verified" | "contract-unverified" | "unknown";

export interface ApprovalStatus extends ApprovalCandidate {
  /** Current allowance (ERC-20 / Permit2) in base units; "1" for active NFT approvals. */
  allowance: bigint;
  expiration?: number;
  tokenSymbol?: string;
  tokenName?: string;
  tokenDecimals?: number;
  spenderLabel?: string;
  spenderType: SpenderType;
  spenderName?: string;
}

export interface RatedApproval extends ApprovalStatus {
  risk: Severity;
  reasons: string[];
}

export function rateApproval(a: ApprovalStatus, chainId: number, nowSec: number): RatedApproval {
  const reasons: string[] = [];
  let risk: Severity = "info";
  const known = knownContract(a.spender, chainId);
  const unlimited = a.kind === "nft-all" || (a.kind === "permit2" ? isUnlimited(a.allowance, 160) : isUnlimited(a.allowance));
  if (a.spenderType === "eoa") {
    risk = "danger";
    reasons.push("Spender is a personal wallet, not a contract. Approvals to wallets are how drainers take tokens.");
  } else if (!known && a.spenderType === "contract-unverified") {
    risk = "danger";
    reasons.push("Spender contract has no verified source code.");
  } else if (!known && unlimited) {
    risk = "warning";
  }
  if (unlimited) reasons.push(a.kind === "nft-all" ? "Can move every item in this collection." : "Unlimited amount.");
  if (a.kind === "permit2" && a.expiration && a.expiration < nowSec) {
    return { ...a, risk: "info", reasons: ["Expired. Can no longer be used."] };
  }
  if (a.lastTime && nowSec - a.lastTime > 365 * 86400) {
    reasons.push("Set more than a year ago.");
    if (risk === "info" && unlimited) risk = "warning";
  }
  if (known) reasons.unshift(`${known.label}.`);
  return { ...a, spenderLabel: known?.label ?? a.spenderLabel, risk, reasons };
}

export interface HealthInput {
  approvals: RatedApproval[];
  /** EIP-7702 delegate contract, if the account has one. */
  delegate?: string | null;
  lookalikes: number;
}

export interface HealthReport {
  score: number;
  grade: "Good" | "Fair" | "At risk";
  flags: Flag[];
}

export function scoreHealth(input: HealthInput): HealthReport {
  let score = 100;
  const flags: Flag[] = [];
  const danger = input.approvals.filter((a) => a.risk === "danger").length;
  const warn = input.approvals.filter((a) => a.risk === "warning").length;
  if (danger) {
    score -= Math.min(60, danger * 25);
    flags.push({ id: "risky-approvals", severity: "danger", title: `${danger} risky approval${danger === 1 ? "" : "s"}`, detail: "Revoke these first." });
  }
  if (warn) {
    score -= Math.min(30, warn * 6);
    flags.push({ id: "open-approvals", severity: "warning", title: `${warn} unlimited approval${warn === 1 ? "" : "s"}`, detail: "Revoke the ones you no longer use." });
  }
  if (input.delegate) {
    const k = knownContract(input.delegate);
    score -= k ? 5 : 45;
    flags.push(
      k
        ? { id: "delegation", severity: "info", title: "Smart account enabled", detail: `This wallet runs ${k.label} code (EIP-7702).` }
        : { id: "delegation-unknown", severity: "danger", title: "Unknown smart-account code", detail: "This wallet is delegated to a contract Morblet doesn't recognise. If you didn't do this, move your funds now." },
    );
  }
  if (input.lookalikes) {
    score -= Math.min(15, input.lookalikes * 5);
    flags.push({ id: "poisoning", severity: "warning", title: `${input.lookalikes} look-alike address${input.lookalikes === 1 ? "" : "es"} in history`, detail: "Never copy an address from your transaction history." });
  }
  score = Math.max(0, Math.min(100, score));
  return { score, grade: score >= 85 ? "Good" : score >= 60 ? "Fair" : "At risk", flags };
}

/** Parses the EIP-7702 delegation designator `0xef0100 || address` from account code. */
export function delegateFromCode(code: string | undefined | null): string | null {
  if (!code) return null;
  const c = code.toLowerCase();
  if (c.startsWith("0xef0100") && c.length === 2 + 6 + 40) return `0x${c.slice(8)}`;
  return null;
}
