import { isAddress, isHex, type Hex } from "viem";
import { decodeCall, type DecodedCall } from "../tx/calldata";
import { explain, type Explanation } from "../tx/signature";
import { formatExact as formatAmount } from "../util/format";

export type Decision = "allow" | "ask" | "deny";

export interface WardenPolicy {
  version: 1;
  /** Chain ids the agent may use. */
  chains: number[];
  /** Max native coin per transaction, in wei (decimal string). */
  maxNativePerTx: string;
  /** Max native coin per UTC day across all transactions, in wei. */
  maxNativePerDay: string;
  /** Contracts the agent may call without asking. */
  allowContracts: string[];
  /** Addresses that may receive coins or tokens without asking. */
  allowRecipients: string[];
  /** What to do with approve / permit / setApprovalForAll. */
  approvals: "ask" | "deny";
  /** Calls to contracts that are not on allowContracts. */
  unknownContracts: "ask" | "deny";
  /** Typed-data signatures (permits, orders). Plain sign-in messages are always allowed. */
  typedSignatures: "ask" | "deny";
}

export const DEFAULT_POLICY: WardenPolicy = {
  version: 1,
  chains: [8453, 4663],
  maxNativePerTx: "10000000000000000", // 0.01 ETH
  maxNativePerDay: "50000000000000000", // 0.05 ETH
  allowContracts: [],
  allowRecipients: [],
  approvals: "ask",
  unknownContracts: "ask",
  typedSignatures: "ask",
};

export interface TxRequest {
  chainId: number;
  to: string;
  value?: bigint;
  data?: Hex;
  authorizationList?: unknown[];
}

export interface SpendState {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  nativeSpent: bigint;
}

export interface PolicyResult {
  decision: Decision;
  reasons: string[];
  call?: DecodedCall;
  explanation?: Explanation;
}

const RANK: Record<Decision, number> = { allow: 0, ask: 1, deny: 2 };

function worst(a: Decision, b: Decision): Decision {
  return RANK[a] >= RANK[b] ? a : b;
}

export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function validatePolicy(p: unknown): WardenPolicy {
  const o = (p ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  if (o.version !== 1) errors.push("version must be 1");
  if (!Array.isArray(o.chains) || !o.chains.every((c) => Number.isInteger(c) && (c as number) > 0)) errors.push("chains must be a list of chain ids");
  for (const k of ["maxNativePerTx", "maxNativePerDay"] as const) {
    if (typeof o[k] !== "string" || !/^\d+$/.test(o[k] as string)) errors.push(`${k} must be a wei amount as a string of digits`);
  }
  for (const k of ["allowContracts", "allowRecipients"] as const) {
    if (!Array.isArray(o[k]) || !(o[k] as unknown[]).every((a) => typeof a === "string" && isAddress(a, { strict: false }))) errors.push(`${k} must be a list of addresses`);
  }
  if (o.approvals !== "ask" && o.approvals !== "deny") errors.push('approvals must be "ask" or "deny"');
  if (o.unknownContracts !== "ask" && o.unknownContracts !== "deny") errors.push('unknownContracts must be "ask" or "deny"');
  if (o.typedSignatures !== "ask" && o.typedSignatures !== "deny") errors.push('typedSignatures must be "ask" or "deny"');
  if (errors.length) throw new Error(`Invalid policy: ${errors.join("; ")}`);
  return o as unknown as WardenPolicy;
}

const APPROVAL_FNS = new Set(["approve", "increaseAllowance", "setApprovalForAll", "permit"]);
const TRANSFER_FNS = new Set(["transfer", "transferFrom", "safeTransferFrom", "safeBatchTransferFrom"]);
/** Decoder flags that Warden never signs without a human. Protect RPC refuses them outright. */
export const DANGER_FLAGS: ReadonlySet<string> = new Set(["delegatecall", "ownership", "upgrade", "safe-admin", "bad-multisend", "hidden-steps", "bad-hex"]);

function evaluateCall(policy: WardenPolicy, call: DecodedCall, reasons: string[], nested = false): Decision {
  const allowC = new Set(policy.allowContracts.map((a) => a.toLowerCase()));
  const allowR = new Set(policy.allowRecipients.map((a) => a.toLowerCase()));
  let d: Decision = "allow";
  const to = call.to?.toLowerCase();

  for (const f of call.flags) {
    if (DANGER_FLAGS.has(f.id)) {
      reasons.push(`${f.title}: ${f.detail}`);
      d = worst(d, "ask");
    }
  }

  // Coins sent by any step, not only the outer transaction.
  const value = call.value ?? 0n;
  const plain = call.selector.length < 10;
  if (value > 0n && to && !allowR.has(to) && (plain || !allowC.has(to))) {
    reasons.push(`Pays ${formatAmount(value, 18)} native coin to ${call.to}, an address missing from allowRecipients${plain ? "" : " and allowContracts"}.`);
    d = worst(d, "ask");
  }
  if (nested && value > BigInt(policy.maxNativePerTx)) {
    reasons.push(`One step pays ${formatAmount(value, 18)} native coin, above the ${formatAmount(BigInt(policy.maxNativePerTx), 18)} cap per transaction.`);
    d = worst(d, "ask");
  }

  const fn = call.functionName;
  if (fn && APPROVAL_FNS.has(fn)) {
    const isRevoke = call.flags.some((f) => f.id === "revoke");
    if (!isRevoke) {
      reasons.push(`Approval: ${call.summary}`);
      d = worst(d, policy.approvals);
    }
  } else if (fn && TRANSFER_FNS.has(fn)) {
    for (const c of call.counterparties.filter((x) => x.role === "recipient")) {
      if (!allowR.has(c.address.toLowerCase())) {
        reasons.push(`Moves tokens to ${c.address}, an address missing from allowRecipients.`);
        d = worst(d, "ask");
      }
    }
  } else if (call.nested.length) {
    // Batches are judged by their steps; the batch contract itself must still be allowed.
    if (to && !allowC.has(to)) {
      reasons.push(`Batch contract ${call.to} is not on allowContracts.`);
      d = worst(d, policy.unknownContracts);
    }
    for (const n of call.nested) d = worst(d, evaluateCall(policy, n, reasons, true));
    return d;
  }

  // Every contract the agent touches must be listed, including token contracts,
  // so a look-alike token can't be used. Approvals were already judged above.
  const isApproval = !!fn && APPROVAL_FNS.has(fn);
  if (to && call.selector.length === 10 && !allowC.has(to) && !isApproval) {
    reasons.push(`Contract ${call.to} is not on allowContracts.`);
    d = worst(d, policy.unknownContracts);
  }
  return d;
}

/** Decides whether an agent's transaction may be signed without a human. */
export function evaluateTx(policy: WardenPolicy, tx: TxRequest, state: SpendState, now = new Date()): PolicyResult {
  const reasons: string[] = [];
  let decision: Decision = "allow";

  if (!isAddress(tx.to, { strict: false })) return { decision: "deny", reasons: ["The recipient is not a valid address."] };
  const data = (tx.data ?? "0x") as Hex;
  if (!isHex(data)) return { decision: "deny", reasons: ["Data must be hex."] };
  const value = tx.value ?? 0n;
  if (value < 0n) return { decision: "deny", reasons: ["Value can't be negative."] };

  if (!policy.chains.includes(tx.chainId)) {
    return { decision: "deny", reasons: [`The policy does not cover chain ${tx.chainId}.`] };
  }
  if (tx.authorizationList && tx.authorizationList.length) {
    return { decision: "deny", reasons: ["EIP-7702 delegations are never signed by Warden. They hand the whole wallet to a contract."] };
  }

  const perTx = BigInt(policy.maxNativePerTx);
  const perDay = BigInt(policy.maxNativePerDay);
  const spent = state.day === utcDay(now) ? state.nativeSpent : 0n;
  if (value > perTx) {
    reasons.push(`Pays ${formatAmount(value, 18)} native coin, above the ${formatAmount(perTx, 18)} cap per transaction.`);
    decision = worst(decision, "ask");
  }
  if (spent + value > perDay) {
    reasons.push(`Today's total would reach ${formatAmount(spent + value, 18)}; the daily limit is ${formatAmount(perDay, 18)}.`);
    decision = worst(decision, "ask");
  }

  const call = decodeCall({ data, to: tx.to, value, chainId: tx.chainId });
  if (data === "0x" || data.length < 10) {
    if (value > 0n && !policy.allowRecipients.map((a) => a.toLowerCase()).includes(tx.to.toLowerCase())) {
      reasons.push(`${tx.to} is missing from allowRecipients.`);
      decision = worst(decision, "ask");
    }
  } else {
    decision = worst(decision, evaluateCall(policy, call, reasons));
  }
  return { decision, reasons, call };
}

/** Decides whether a signature request may be signed without a human. */
export function evaluateSignature(policy: WardenPolicy, payload: string): PolicyResult {
  const explanation = explain(payload);
  if (explanation.kind === "hash") return { decision: "deny", reasons: ["Raw hash signatures are blind and are never signed by Warden."], explanation };
  if (explanation.kind === "authorization") return { decision: "deny", reasons: ["EIP-7702 delegations are never signed by Warden."], explanation };
  if (explanation.kind === "message") return { decision: "allow", reasons: [], explanation };
  if (explanation.kind === "typed-data") {
    const reasons = [`${explanation.title}: ${explanation.summary}`];
    if (explanation.chainId !== undefined && !policy.chains.includes(explanation.chainId)) {
      return { decision: "deny", reasons: [`The policy does not cover chain ${explanation.chainId}.`], explanation };
    }
    return { decision: policy.typedSignatures, reasons, explanation };
  }
  return { decision: "deny", reasons: ["Warden can't read this signature request."], explanation };
}
