import { parseTransaction, recoverTransactionAddress, isHex, keccak256, type Hex, type TransactionSerialized } from "viem";
import { decodeCall, type DecodedCall } from "../tx/calldata";
import { knownContract } from "../known";
import { DANGER_FLAGS } from "../policy/policy";
import type { SimResult } from "../sim/simulate";
import { formatAmount } from "../util/format";

/**
 * Protect RPC: the checks a signed transaction must pass before Morblet forwards it to the chain.
 *
 * Two steps so the server can fetch what the rules need in between:
 *   1. readRawTx: parse and recover the sender (no network).
 *   2. judgeTx: decide from the decoded call, the scam-address list, which addresses have code, and
 *      the simulation. Pure.
 */

export interface RawTxFacts {
  hash: string;
  chainId: number | null;
  from: string;
  to: string | null;
  value: bigint;
  data: Hex;
  nonce: number;
  type: string;
  /** EIP-7702 delegate contracts this transaction sets. */
  delegates: string[];
  call: DecodedCall | null;
  /** Spenders and operators the call grants power to (approvals that are not revokes). */
  grantees: string[];
  /** Every address the transaction touches: to, counterparties, delegates. */
  addresses: string[];
}

export class RawTxError extends Error {}

const MAX_RAW_BYTES = 128 * 1024;
const lc = (s: string) => s.toLowerCase();

const GRANT_FNS = new Set(["approve", "increaseAllowance", "setApprovalForAll", "permit"]);

function grantsOf(call: DecodedCall, out: Set<string>) {
  const isRevoke = call.flags.some((f) => f.id === "revoke");
  if (call.functionName && GRANT_FNS.has(call.functionName) && !isRevoke) {
    for (const c of call.counterparties) if (c.role !== "recipient") out.add(lc(c.address));
  }
  for (const n of call.nested) grantsOf(n, out);
}

function addressesOf(call: DecodedCall, out: Set<string>) {
  if (call.to) out.add(lc(call.to));
  for (const c of call.counterparties) out.add(lc(c.address));
  for (const n of call.nested) addressesOf(n, out);
}

/** Parses a signed raw transaction and recovers its sender. Throws RawTxError on anything malformed. */
export async function readRawTx(raw: unknown): Promise<RawTxFacts> {
  if (typeof raw !== "string" || !isHex(raw) || raw.length < 4) throw new RawTxError("The transaction must be a 0x hex string.");
  if ((raw.length - 2) / 2 > MAX_RAW_BYTES) throw new RawTxError("The transaction is too large.");
  let tx: ReturnType<typeof parseTransaction>;
  try {
    tx = parseTransaction(raw as TransactionSerialized);
  } catch {
    throw new RawTxError("The transaction could not be parsed.");
  }
  if (tx.r === undefined || tx.s === undefined) throw new RawTxError("The transaction is not signed.");
  let from: string;
  try {
    from = await recoverTransactionAddress({ serializedTransaction: raw as TransactionSerialized });
  } catch {
    throw new RawTxError("The signature could not be checked.");
  }
  const data = (tx.data ?? "0x") as Hex;
  const to = tx.to ?? null;
  const value = tx.value ?? 0n;
  const delegates = ((tx as { authorizationList?: { address: string }[] }).authorizationList ?? []).map((a) => lc(a.address));
  let call: DecodedCall | null = null;
  if (to && data.length >= 10) {
    try {
      call = decodeCall({ data, to, value, chainId: tx.chainId });
    } catch {
      call = null;
    }
  }
  const grantees = new Set<string>();
  const addresses = new Set<string>();
  if (to) addresses.add(lc(to));
  for (const d of delegates) addresses.add(d);
  if (call) {
    grantsOf(call, grantees);
    addressesOf(call, addresses);
  }
  return {
    hash: keccak256(raw as Hex),
    chainId: tx.chainId ?? null,
    from,
    to,
    value,
    data,
    nonce: tx.nonce ?? 0,
    type: tx.type ?? "legacy",
    delegates,
    call,
    grantees: [...grantees],
    addresses: [...addresses].filter((a) => /^0x[0-9a-f]{40}$/.test(a)),
  };
}

export interface JudgeContext {
  chainId: number;
  /** True when the address is on the scam-address list. */
  blocked: (address: string) => boolean;
  /** Whether each address has contract code (lowercase keys). Missing = unknown. */
  hasCode: Record<string, boolean>;
  /** eth_simulateV1 result for this transaction, or null if it couldn't run. */
  sim: SimResult | null;
  nativeSymbol?: string;
}

export interface ProtectVerdict {
  decision: "forward" | "block";
  /** Short reasons, most serious first. Shown in the wallet's error message. */
  reasons: string[];
  /** Things checked that did not block, for the setup page's test box. */
  notes: string[];
  summary: string;
}

/** JSON-RPC error code Morblet uses for a refused transaction (EIP-1474: transaction rejected). */
export const PROTECT_REJECT_CODE = -32003;

export function judgeTx(f: RawTxFacts, ctx: JudgeContext): ProtectVerdict {
  const reasons: string[] = [];
  const notes: string[] = [];
  const native = ctx.nativeSymbol ?? "ETH";

  if (f.chainId !== null && f.chainId !== ctx.chainId) {
    reasons.push(`Signed for chain ${f.chainId}, but this endpoint is for chain ${ctx.chainId}.`);
  }
  if (f.chainId === null) notes.push("Legacy transaction without a chain id: it could be replayed on other chains.");

  for (const d of f.delegates) {
    const k = knownContract(d);
    if (ctx.blocked(d)) reasons.push(`Delegates this wallet (EIP-7702) to ${d}, a reported scam address.`);
    else if (!k) reasons.push(`Delegates this wallet (EIP-7702) to ${d}, a contract Morblet doesn't recognise. That code would control everything in the wallet.`);
    else notes.push(`Sets smart-account code: ${k.label}.`);
  }

  for (const a of f.addresses) {
    if (ctx.blocked(a)) reasons.push(`Touches ${a}, a reported scam address.`);
  }

  if (f.call) {
    const walk = (c: DecodedCall) => {
      for (const flag of c.flags) if (DANGER_FLAGS.has(flag.id) && flag.severity === "danger") reasons.push(`${flag.title}: ${flag.detail}`);
      c.nested.forEach(walk);
    };
    walk(f.call);
  }

  for (const g of f.grantees) {
    if (knownContract(g, ctx.chainId)) continue;
    if (ctx.hasCode[g] === false) reasons.push(`Gives ${g}, a personal wallet, the right to move your tokens. Approvals to wallets are how drainers take tokens.`);
  }

  if (ctx.sim) {
    if (!ctx.sim.ok) notes.push(`Simulation: the transaction would fail (${ctx.sim.revert ?? "reverts"}).`);
    for (const a of ctx.sim.approvals) {
      const s = lc(a.spender);
      const granting = a.amount !== "0" && a.amount !== "false";
      if (!granting) continue;
      if (ctx.blocked(s)) reasons.push(`Simulation: grants an approval to ${a.spender}, a reported scam address.`);
      else if (ctx.hasCode[s] === false && !knownContract(s, ctx.chainId) && !f.grantees.includes(s)) reasons.push(`Simulation: grants an approval to ${a.spender}, a personal wallet.`);
    }
    for (const c of ctx.sim.changes) {
      if (BigInt(c.delta) < 0n && c.counterparty && ctx.blocked(c.counterparty)) reasons.push(`Simulation: sends assets to ${c.counterparty}, a reported scam address.`);
    }
    if (ctx.sim.ok) notes.push(`Simulation ran: ${ctx.sim.changes.filter((c) => BigInt(c.delta) < 0n).length} outgoing asset change(s), ${ctx.sim.approvals.length} approval change(s).`);
  } else {
    notes.push("Simulation was not available, so only the static checks ran.");
  }

  const summary = f.call?.summary ?? (f.to ? (f.value > 0n ? `Sends ${formatAmount(f.value, 18)} ${native} to ${f.to}` : `Calls ${f.to}`) : "Deploys a contract");
  const unique = [...new Set(reasons)];
  return { decision: unique.length ? "block" : "forward", reasons: unique, notes, summary };
}

/** The JSON-RPC error message a wallet shows when Morblet refuses a transaction. */
export function rejectMessage(v: ProtectVerdict, siteUrl: string): string {
  const head = v.reasons.slice(0, 2).join(" ");
  const msg = `Morblet Protect blocked this transaction: ${head}`;
  const tail = ` Details: ${siteUrl.replace(/\/$/, "")}/protect`;
  return (msg.length > 380 ? `${msg.slice(0, 377)}...` : msg) + tail;
}
