import { toFunctionSelector, type Hex } from "viem";
import { knownContract, PERMIT2 } from "../known";
import { decodeCall, type DecodedCall } from "../tx/calldata";
import type { Severity } from "../types";
import { formatAmount, isUnlimited, shortAddress } from "../util/format";

/**
 * Drain Autopsy: rebuilds how a wallet was emptied from its own history.
 *
 * Pure: the server reads the chain (the wallet's transactions, token transfers, the transactions that
 * moved tokens out, and where the receivers sent them next) and this module puts the story together.
 */

export interface AutopsyTx {
  hash: string;
  from: string;
  to: string | null;
  value: bigint;
  input: string;
  ok: boolean;
  timestamp: number;
}

export interface AutopsyTransfer {
  hash: string;
  token: string;
  symbol?: string;
  decimals?: number;
  /** "ERC-20", "ERC-721", "ERC-1155". */
  type?: string;
  from: string;
  to: string;
  /** Base units, decimal string. NFTs: "1" or the amount for ERC-1155. */
  value: string;
  timestamp: number;
}

export interface AutopsyInput {
  chainId: number;
  victim: string;
  /** Transactions the wallet signed itself, any order. */
  outgoing: AutopsyTx[];
  /** Token transfers in and out of the wallet, any order. */
  transfers: AutopsyTransfer[];
  /** Transactions by hash that moved tokens out of the wallet without the wallet signing them. */
  drainTxs: AutopsyTx[];
  /** Outgoing token transfers of addresses that received drained funds (one entry per address read). */
  forwards?: { address: string; transfers: AutopsyTransfer[]; hop: number }[];
  /** USD price per token (lowercase address) and "native", when a price source knew it. */
  prices?: Record<string, number>;
  /** Current EIP-7702 delegate of the wallet, if any. */
  delegate?: string | null;
  /** A transaction hash the user pasted: the incident is built around it. */
  focusHash?: string;
  nativeSymbol?: string;
}

export type EventKind = "approval" | "permit" | "delegation" | "drain" | "self-send" | "native-out";

export interface AutopsyEvent {
  kind: EventKind;
  time: number;
  hash: string;
  severity: Severity;
  title: string;
  detail: string;
  token?: string;
  counterparty?: string;
  /** For approvals and permits: the drain events this one made possible. */
  opens?: number;
}

export interface Loss {
  token: string;
  symbol: string;
  decimals?: number;
  standard: "native" | "erc20" | "nft";
  raw: string;
  amount: string;
  usd: number | null;
  /** Moved by someone else's transaction (allowance or permit) vs. signed by the wallet itself. */
  taken: boolean;
}

export interface FlowEdge {
  from: string;
  to: string;
  hop: number;
  transfers: number;
  tokens: string[];
}

export interface AutopsyReport {
  chainId: number;
  victim: string;
  found: boolean;
  /** How the wallet was emptied, in one sentence. */
  cause: "allowance" | "permit" | "key" | "mixed" | "none";
  causeText: string;
  events: AutopsyEvent[];
  losses: Loss[];
  totalUsd: number | null;
  /** Every loss had a price. */
  usdComplete: boolean;
  window: { start: number; end: number } | null;
  receivers: { address: string; transfers: number }[];
  flow: FlowEdge[];
  collectors: { address: string; inflows: number }[];
  /** First approval or permit that the drain used. */
  door: AutopsyEvent | null;
}

const lc = (s: string | null | undefined) => (s ?? "").toLowerCase();
const ZERO = "0x0000000000000000000000000000000000000000";
const SIX_HOURS = 6 * 3600;

/** Permit-style calls: the owner signed a message off-chain and someone else submitted it. */
const PERMIT_SIGS = [
  "function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function permit(address owner, ((address token, uint160 amount, uint48 expiration, uint48 nonce) details, address spender, uint256 sigDeadline) permitSingle, bytes signature)",
  "function permit(address owner, ((address token, uint160 amount, uint48 expiration, uint48 nonce)[] details, address spender, uint256 sigDeadline) permitBatch, bytes signature)",
  "function permitTransferFrom(((address token, uint256 amount) permitted, uint256 nonce, uint256 deadline) permit, (address to, uint256 requestedAmount) transferDetails, address owner, bytes signature)",
  "function permitTransferFrom(((address token, uint256 amount)[] permitted, uint256 nonce, uint256 deadline) permit, (address to, uint256 requestedAmount)[] transferDetails, address owner, bytes signature)",
  "function permitWitnessTransferFrom(((address token, uint256 amount) permitted, uint256 nonce, uint256 deadline) permit, (address to, uint256 requestedAmount) transferDetails, address owner, bytes32 witness, string witnessTypeString, bytes signature)",
  "function permitWitnessTransferFrom(((address token, uint256 amount)[] permitted, uint256 nonce, uint256 deadline) permit, (address to, uint256 requestedAmount)[] transferDetails, address owner, bytes32 witness, string witnessTypeString, bytes signature)",
];
export const PERMIT_SELECTORS: ReadonlySet<string> = new Set(PERMIT_SIGS.map((s) => toFunctionSelector(s)));

/**
 * Whether a transaction's input runs a permit for this owner: directly, or nested inside a drainer
 * contract's call (nested calldata starts on a 32-byte word after the outer selector).
 */
export function permitInInput(input: string, owner: string): { selector: string; nested: boolean } | null {
  const hex = lc(input);
  if (!/^0x[0-9a-f]*$/.test(hex) || hex.length < 10) return null;
  const ownerWord = lc(owner).replace(/^0x/, "").padStart(64, "0");
  if (!hex.includes(ownerWord)) return null;
  const direct = hex.slice(0, 10);
  if (PERMIT_SELECTORS.has(direct)) return { selector: direct, nested: false };
  for (let i = 10; i + 8 <= hex.length; i += 64) {
    const sel = `0x${hex.slice(i, i + 8)}`;
    if (PERMIT_SELECTORS.has(sel)) return { selector: sel, nested: true };
  }
  return null;
}

interface GrantedApproval {
  kind: "erc20" | "nft-all" | "permit2";
  token: string;
  spender: string;
  unlimited: boolean;
  hash: string;
  time: number;
}

function approvalsIn(call: DecodedCall, to: string | null, out: Omit<GrantedApproval, "hash" | "time">[]) {
  const target = lc(call.to ?? to);
  const fn = call.functionName;
  if ((fn === "approve" || fn === "increaseAllowance") && call.args.length === 2) {
    const amount = BigInt(call.args[1]!.value || "0");
    if (amount > 0n) out.push({ kind: "erc20", token: target, spender: lc(call.args[0]!.value), unlimited: isUnlimited(amount) });
  } else if (fn === "approve" && call.args.length === 4) {
    const amount = BigInt(call.args[2]!.value || "0");
    if (amount > 0n) out.push({ kind: "permit2", token: lc(call.args[0]!.value), spender: lc(call.args[1]!.value), unlimited: isUnlimited(amount, 160) });
  } else if (fn === "setApprovalForAll" && call.args[1]?.value === "true") {
    out.push({ kind: "nft-all", token: target, spender: lc(call.args[0]!.value), unlimited: true });
  }
  for (const n of call.nested) approvalsIn(n, n.to ?? to, out);
}

function grantedApprovals(outgoing: AutopsyTx[], chainId: number): GrantedApproval[] {
  const all: GrantedApproval[] = [];
  for (const tx of outgoing) {
    if (!tx.ok || !tx.input || tx.input.length < 10) continue;
    let call: DecodedCall;
    try {
      call = decodeCall({ data: tx.input as Hex, to: tx.to ?? undefined, chainId });
    } catch {
      continue;
    }
    const found: Omit<GrantedApproval, "hash" | "time">[] = [];
    approvalsIn(call, tx.to, found);
    for (const a of found) if (/^0x[0-9a-f]{40}$/.test(a.token) && /^0x[0-9a-f]{40}$/.test(a.spender)) all.push({ ...a, hash: tx.hash, time: tx.timestamp });
  }
  return all.sort((a, b) => a.time - b.time);
}

function standardOf(t: AutopsyTransfer): "erc20" | "nft" {
  return t.type && /721|1155/.test(t.type) ? "nft" : "erc20";
}

function label(address: string, chainId: number): string {
  const k = knownContract(address, chainId);
  return k ? `${k.label} (${shortAddress(address)})` : shortAddress(address);
}

function tokenName(t: Pick<AutopsyTransfer, "symbol" | "token">): string {
  const s = (t.symbol ?? "").trim();
  return s && s.length <= 24 ? s : shortAddress(t.token);
}

export function buildAutopsy(input: AutopsyInput): AutopsyReport {
  const me = lc(input.victim);
  const chainId = input.chainId;
  const native = input.nativeSymbol ?? "ETH";
  const signedByMe = new Set(input.outgoing.map((t) => lc(t.hash)));
  const drainTxByHash = new Map(input.drainTxs.map((t) => [lc(t.hash), t]));
  const focus = lc(input.focusHash);

  const outflows = input.transfers.filter((t) => lc(t.from) === me && lc(t.to) !== me && /^\d+$/.test(t.value) && t.value !== "0" && lc(t.to) !== ZERO);
  const taken = outflows.filter((t) => !signedByMe.has(lc(t.hash)));
  const selfOut = outflows.filter((t) => signedByMe.has(lc(t.hash)));
  const nativeOut = input.outgoing.filter((t) => t.ok && t.value > 0n && t.to && lc(t.to) !== me);

  // The incident window: from the first to the last transfer taken by someone else, or around the pasted transaction.
  let start: number | null = null;
  let end: number | null = null;
  if (taken.length) {
    start = Math.min(...taken.map((t) => t.timestamp));
    end = Math.max(...taken.map((t) => t.timestamp));
  }
  const focusTime =
    input.outgoing.find((t) => lc(t.hash) === focus)?.timestamp ??
    input.transfers.find((t) => lc(t.hash) === focus)?.timestamp ??
    input.drainTxs.find((t) => lc(t.hash) === focus)?.timestamp;
  if (focus && focusTime !== undefined) {
    start = start === null ? focusTime : Math.min(start, focusTime);
    end = end === null ? focusTime : Math.max(end, focusTime);
  }

  if (start === null || end === null) {
    return {
      chainId,
      victim: input.victim,
      found: false,
      cause: "none",
      causeText: "No tokens left this wallet through someone else's transaction. If the key leaked, paste the hash of a transaction that emptied it.",
      events: [],
      losses: [],
      totalUsd: null,
      usdComplete: true,
      window: null,
      receivers: [],
      flow: [],
      collectors: [],
      door: null,
    };
  }
  const inWindow = (time: number) => time >= start! - SIX_HOURS && time <= end! + SIX_HOURS;
  const events: AutopsyEvent[] = [];

  // 1. Signed-by-the-wallet outflows close to the drain: a leaked key looks exactly like this.
  const selfInWindow = selfOut.filter((t) => inWindow(t.timestamp));
  const nativeInWindow = nativeOut.filter((t) => inWindow(t.timestamp) && (t.input === "0x" || t.input === ""));
  for (const t of selfInWindow) {
    const amount = standardOf(t) === "nft" ? (t.value === "1" ? "1 item" : `${t.value} items`) : t.decimals !== undefined ? formatAmount(BigInt(t.value), t.decimals) : `${t.value} units`;
    events.push({ kind: "self-send", time: t.timestamp, hash: t.hash, severity: "warning", title: `${amount} ${tokenName(t)} sent by the wallet itself`, detail: `Signed with this wallet's key, to ${label(t.to, chainId)}.`, token: lc(t.token), counterparty: lc(t.to) });
  }
  for (const t of nativeInWindow) {
    events.push({ kind: "native-out", time: t.timestamp, hash: t.hash, severity: "warning", title: `${formatAmount(t.value, 18)} ${native} sent by the wallet itself`, detail: `Signed with this wallet's key, to ${label(t.to!, chainId)}.`, counterparty: lc(t.to) });
  }

  // 2. Transfers taken by someone else, and what the taking transaction ran.
  const approvals = grantedApprovals(input.outgoing, chainId);
  const doors = new Map<string, AutopsyEvent>();
  let permitDrains = 0;
  let allowanceDrains = 0;
  for (const t of taken) {
    const dtx = drainTxByHash.get(lc(t.hash));
    const callers = new Set([lc(dtx?.from), lc(dtx?.to)].filter(Boolean));
    const amount = standardOf(t) === "nft" ? (t.value === "1" ? "1 item" : `${t.value} items`) : t.decimals !== undefined ? formatAmount(BigInt(t.value), t.decimals) : `${t.value} units`;
    const permit = dtx ? permitInInput(dtx.input, me) : null;
    events.push({
      kind: "drain",
      time: t.timestamp,
      hash: t.hash,
      severity: "danger",
      title: `${amount} ${tokenName(t)} taken`,
      detail: `Moved to ${label(t.to, chainId)} by ${dtx ? `a transaction from ${label(dtx.from, chainId)}` : "a transaction this wallet didn't sign"}${permit ? ", using a signed permit" : ""}.`,
      token: lc(t.token),
      counterparty: lc(t.to),
    });
    if (permit) {
      permitDrains++;
      const key = `permit:${lc(t.hash)}`;
      if (!doors.has(key)) {
        doors.set(key, {
          kind: "permit",
          time: t.timestamp,
          hash: t.hash,
          severity: "danger",
          title: "A signed permit was used",
          detail: `${permit.selector === toFunctionSelector(PERMIT_SIGS[0]!) ? "An ERC-2612 permit" : "A Permit2 signature"} that this wallet signed off-chain was submitted by ${dtx ? label(dtx.from, chainId) : "someone else"}. A permit is a signature, not a transaction, so it never showed in the wallet's history.`,
          token: lc(t.token),
          counterparty: lc(dtx?.from),
          opens: 0,
        });
      }
      doors.get(key)!.opens! += 1;
      continue;
    }
    // The latest approval before the drain whose spender ran the drain (directly or through Permit2).
    const match = [...approvals]
      .reverse()
      .find((a) => a.time <= t.timestamp && (a.token === lc(t.token) || a.kind === "permit2") && (callers.has(a.spender) || (a.spender === PERMIT2 && a.token === lc(t.token))));
    if (match) {
      allowanceDrains++;
      const key = `approval:${match.hash}:${match.token}:${match.spender}`;
      if (!doors.has(key)) {
        const tok = input.transfers.find((x) => lc(x.token) === match.token);
        const what = match.kind === "nft-all" ? "every item in" : match.unlimited ? "an unlimited amount of" : "an amount of";
        doors.set(key, {
          kind: "approval",
          time: match.time,
          hash: match.hash,
          severity: "danger",
          title: `Approval signed: ${tokenName({ symbol: tok?.symbol, token: match.token })} to ${label(match.spender, chainId)}`,
          detail: `This wallet let ${label(match.spender, chainId)} move ${what} ${tokenName({ symbol: tok?.symbol, token: match.token })}${match.spender === PERMIT2 ? " through Permit2" : ""}. The drain used it later.`,
          token: match.token,
          counterparty: match.spender,
          opens: 0,
        });
      }
      doors.get(key)!.opens! += 1;
    }
  }
  events.push(...doors.values());

  if (input.delegate && !knownContract(input.delegate)) {
    events.push({ kind: "delegation", time: end, hash: "", severity: "danger", title: "Wallet now runs unknown smart-account code", detail: `The account is delegated (EIP-7702) to ${input.delegate}. Whoever controls that code controls the wallet.`, counterparty: lc(input.delegate) });
  }

  events.sort((a, b) => a.time - b.time || rank(a.kind) - rank(b.kind));

  // 3. Losses by token.
  const prices = input.prices ?? {};
  const lossMap = new Map<string, Loss & { rawBig: bigint }>();
  const addLoss = (key: string, base: Omit<Loss, "raw" | "amount" | "usd">, raw: bigint) => {
    const cur = lossMap.get(key) ?? { ...base, raw: "0", amount: "0", usd: null, rawBig: 0n };
    cur.rawBig += raw;
    cur.taken = cur.taken || base.taken;
    lossMap.set(key, cur);
  };
  for (const t of [...taken.map((x) => ({ t: x, taken: true })), ...selfInWindow.map((x) => ({ t: x, taken: false }))]) {
    const std = standardOf(t.t);
    let raw: bigint;
    try {
      raw = BigInt(t.t.value);
    } catch {
      continue;
    }
    addLoss(lc(t.t.token), { token: lc(t.t.token), symbol: tokenName(t.t), decimals: std === "erc20" ? t.t.decimals : 0, standard: std, taken: t.taken }, raw);
  }
  for (const t of nativeInWindow) addLoss("native", { token: "native", symbol: native, decimals: 18, standard: "native", taken: false }, t.value);
  let usdComplete = true;
  let totalUsd = 0;
  const losses: Loss[] = [...lossMap.values()].map(({ rawBig, ...l }) => {
    const amount = l.standard === "nft" ? `${rawBig.toString()} item${rawBig === 1n ? "" : "s"}` : l.decimals !== undefined ? formatAmount(rawBig, l.decimals) : `${rawBig.toString()} units`;
    const price = prices[l.token];
    let usd: number | null = null;
    if (l.standard !== "nft" && price !== undefined && l.decimals !== undefined) {
      usd = (Number(rawBig) / 10 ** l.decimals) * price;
      totalUsd += usd;
    } else {
      usdComplete = false;
    }
    return { ...l, raw: rawBig.toString(), amount, usd };
  });
  losses.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));

  // 4. Where the funds went.
  const recv = new Map<string, number>();
  for (const t of [...taken, ...selfInWindow]) recv.set(lc(t.to), (recv.get(lc(t.to)) ?? 0) + 1);
  for (const t of nativeInWindow) recv.set(lc(t.to), (recv.get(lc(t.to)) ?? 0) + 1);
  const receivers = [...recv.entries()].map(([address, transfers]) => ({ address, transfers })).sort((a, b) => b.transfers - a.transfers);

  const flow: FlowEdge[] = receivers.map((r) => ({ from: me, to: r.address, hop: 1, transfers: r.transfers, tokens: [...new Set([...taken, ...selfInWindow].filter((t) => lc(t.to) === r.address).map(tokenName))] }));
  for (const f of input.forwards ?? []) {
    const from = lc(f.address);
    const out = new Map<string, { n: number; tokens: Set<string> }>();
    for (const t of f.transfers) {
      if (lc(t.from) !== from || lc(t.to) === from || lc(t.to) === ZERO || t.value === "0" || t.timestamp < start) continue;
      const cur = out.get(lc(t.to)) ?? { n: 0, tokens: new Set<string>() };
      cur.n++;
      cur.tokens.add(tokenName(t));
      out.set(lc(t.to), cur);
    }
    for (const [to, v] of out) flow.push({ from, to, hop: f.hop + 1, transfers: v.n, tokens: [...v.tokens] });
  }
  const outgoingFrom = new Set(flow.map((e) => e.from));
  const inflow = new Map<string, number>();
  for (const e of flow) if (e.to !== me) inflow.set(e.to, (inflow.get(e.to) ?? 0) + e.transfers);
  const read = new Set((input.forwards ?? []).map((f) => lc(f.address)));
  const collectors = [...inflow.entries()]
    .filter(([a]) => !outgoingFrom.has(a) || !read.has(a))
    .map(([address, inflows]) => ({ address, inflows }))
    .sort((a, b) => b.inflows - a.inflows)
    .slice(0, 5);

  const kinds = { permit: permitDrains > 0, allowance: allowanceDrains > 0, key: selfInWindow.length + nativeInWindow.length > 0 };
  const n = Object.values(kinds).filter(Boolean).length;
  const cause: AutopsyReport["cause"] = n > 1 ? "mixed" : kinds.permit ? "permit" : kinds.allowance ? "allowance" : kinds.key ? "key" : taken.length ? "allowance" : "none";
  const causeText = {
    permit: "Tokens were taken with a permit this wallet signed off-chain. No approval transaction was needed.",
    allowance: allowanceDrains ? "Tokens were taken through an approval this wallet signed earlier." : "Tokens were taken by transactions this wallet didn't sign. The approval that allowed it wasn't found in the history read.",
    key: "Everything left in transactions signed with this wallet's own key. That usually means the key or seed phrase leaked.",
    mixed: "More than one way in: " + [kinds.permit && "a signed permit", kinds.allowance && "an earlier approval", kinds.key && "transactions signed with the wallet's own key"].filter(Boolean).join(", ") + ".",
    none: "No outflows found in this window.",
  }[cause];

  const door = events.find((e) => e.kind === "approval" || e.kind === "permit") ?? null;
  return {
    chainId,
    victim: input.victim,
    found: events.length > 0,
    cause,
    causeText,
    events: events.slice(0, 200),
    losses,
    totalUsd: losses.some((l) => l.usd !== null) ? totalUsd : null,
    usdComplete,
    window: { start, end },
    receivers: receivers.slice(0, 20),
    flow: flow.slice(0, 40),
    collectors,
    door,
  };
}

function rank(k: EventKind): number {
  return { approval: 0, permit: 1, delegation: 2, "native-out": 3, "self-send": 3, drain: 4 }[k];
}

/** From a transaction's Transfer logs, the wallet that lost tokens in it. */
export function victimFromTransfers(transfers: { from: string; to: string }[], txFrom: string): string {
  const counts = new Map<string, number>();
  for (const t of transfers) {
    const f = lc(t.from);
    if (f === ZERO || f === lc(txFrom)) continue;
    counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return top ? top[0] : lc(txFrom);
}

/** ERC-20/721 Transfer(address,address,uint256) topic. */
export const TOPIC_TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
