import { decodeAbiParameters, getAddress, isAddress, type Hex } from "viem";
import { knownContract } from "../known";
import { verdictOf, type Flag, type Verdict } from "../types";
import { formatAmount, isUnlimited, shortAddress } from "../util/format";

/**
 * Transaction simulation with eth_simulateV1 (traceTransfers on). Pure: build the request, parse the
 * response, explain it. The RPC call itself happens in the caller (web API route, extension).
 */

export const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

const T_TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const T_APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const T_APPROVAL_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const T_1155_SINGLE = "0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62";
const T_1155_BATCH = "0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb";

export interface SimTx {
  from: string;
  to?: string | null;
  value?: bigint;
  data?: string;
}

export type AssetStandard = "native" | "erc20" | "erc721" | "erc1155";

/** Amounts are decimal strings so the result survives JSON. */
export interface AssetChange {
  asset: string;
  standard: AssetStandard;
  tokenId?: string;
  /** Signed change for the sender. */
  delta: string;
  /** Who the sender paid or received from, when there was one counterparty. */
  counterparty?: string;
}

export interface ApprovalChange {
  token: string;
  standard: "erc20" | "erc721" | "nft-all";
  spender: string;
  /** erc20: allowance, erc721: token id, nft-all: "true" / "false". */
  amount: string;
}

export interface SimResult {
  ok: boolean;
  revert?: string;
  gasUsed?: string;
  changes: AssetChange[];
  approvals: ApprovalChange[];
}

export interface TokenInfo {
  symbol?: string;
  decimals?: number;
  name?: string;
}

const hex = (n: bigint) => `0x${n.toString(16)}`;

/**
 * Params for eth_simulateV1. Several calls (a wallet_sendCalls batch) run in order in one block.
 * No state overrides: the simulation uses the sender's real balances.
 */
export function simulateParams(txs: SimTx | SimTx[]): unknown[] {
  const calls = (Array.isArray(txs) ? txs : [txs]).map((tx) => {
    const call: Record<string, string> = { from: tx.from };
    if (tx.to) call.to = tx.to;
    if (tx.value && tx.value > 0n) call.value = hex(tx.value);
    if (tx.data && tx.data !== "0x") call.data = tx.data;
    return call;
  });
  return [{ blockStateCalls: [{ calls }], traceTransfers: true, validation: false }, "latest"];
}

interface RawLog {
  address: string;
  topics: string[];
  data: string;
}

interface RawCall {
  status?: string;
  returnData?: string;
  gasUsed?: string;
  logs?: RawLog[];
  error?: { code?: number; message?: string; data?: string };
}

const topicAddress = (t: string | undefined) => (t && t.length === 66 ? getAddress(`0x${t.slice(26)}`) : undefined);
const same = (a: string | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

/** Reads Error(string) from revert data, if present. */
export function revertReason(data: string | undefined): string | undefined {
  if (!data || !data.startsWith("0x08c379a0")) return undefined;
  try {
    const [msg] = decodeAbiParameters([{ type: "string" }], `0x${data.slice(10)}` as Hex);
    return msg;
  } catch {
    return undefined;
  }
}

/** Turns the eth_simulateV1 result into balance changes and approvals for the sender. */
export function parseSimulation(result: unknown, from: string): SimResult {
  const block = Array.isArray(result) ? (result[0] as { calls?: RawCall[] } | undefined) : undefined;
  const calls = block?.calls ?? [];
  if (!calls.length) throw new Error("The simulation returned no result.");
  const failed = calls.findIndex((c) => c.status !== "0x1");
  const gas = calls.reduce((n, c) => n + (c.gasUsed ? BigInt(c.gasUsed) : 0n), 0n);
  const out: SimResult = { ok: failed === -1, gasUsed: gas.toString(), changes: [], approvals: [] };
  if (failed !== -1) {
    const call = calls[failed]!;
    const reason = revertReason(call.returnData) ?? revertReason(call.error?.data) ?? call.error?.message ?? "The transaction reverts.";
    out.revert = calls.length > 1 ? `call ${failed + 1} of ${calls.length}: ${reason}` : reason;
    return out;
  }

  // key -> { delta, counterparties }
  const sums = new Map<string, { asset: string; standard: AssetStandard; tokenId?: string; delta: bigint; with: Set<string> }>();
  const add = (asset: string, standard: AssetStandard, tokenId: string | undefined, delta: bigint, other: string | undefined) => {
    const key = `${asset.toLowerCase()}:${tokenId ?? ""}`;
    const s = sums.get(key) ?? { asset: getAddress(asset), standard, tokenId, delta: 0n, with: new Set<string>() };
    s.delta += delta;
    if (other) s.with.add(other);
    sums.set(key, s);
  };
  const move = (asset: string, standard: AssetStandard, tokenId: string | undefined, src: string | undefined, dst: string | undefined, amount: bigint) => {
    if (src && dst && same(src, dst)) return;
    if (same(src, from)) add(asset, standard, tokenId, -amount, dst);
    if (same(dst, from)) add(asset, standard, tokenId, amount, src);
  };

  for (const log of calls.flatMap((c) => c.logs ?? [])) {
    const t = log.topics ?? [];
    const sig = t[0]?.toLowerCase();
    try {
      if (sig === T_TRANSFER) {
        const src = topicAddress(t[1]);
        const dst = topicAddress(t[2]);
        if (t.length === 4) move(log.address, "erc721", BigInt(t[3]!).toString(), src, dst, 1n);
        else if (t.length === 3) move(log.address, same(log.address, NATIVE) ? "native" : "erc20", undefined, src, dst, BigInt(log.data === "0x" ? 0 : log.data));
      } else if (sig === T_1155_SINGLE && t.length === 4) {
        const [id, value] = decodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], log.data as Hex);
        move(log.address, "erc1155", id.toString(), topicAddress(t[2]), topicAddress(t[3]), value);
      } else if (sig === T_1155_BATCH && t.length === 4) {
        const [ids, values] = decodeAbiParameters([{ type: "uint256[]" }, { type: "uint256[]" }], log.data as Hex);
        ids.forEach((id, i) => move(log.address, "erc1155", id.toString(), topicAddress(t[2]), topicAddress(t[3]), values[i] ?? 0n));
      } else if (sig === T_APPROVAL && same(topicAddress(t[1]), from)) {
        const spender = topicAddress(t[2])!;
        if (t.length === 4) out.approvals.push({ token: getAddress(log.address), standard: "erc721", spender, amount: BigInt(t[3]!).toString() });
        else out.approvals.push({ token: getAddress(log.address), standard: "erc20", spender, amount: BigInt(log.data === "0x" ? 0 : log.data).toString() });
      } else if (sig === T_APPROVAL_ALL && same(topicAddress(t[1]), from)) {
        out.approvals.push({ token: getAddress(log.address), standard: "nft-all", spender: topicAddress(t[2])!, amount: BigInt(log.data) === 0n ? "false" : "true" });
      }
    } catch {
      /* a malformed log is skipped, never guessed */
    }
  }

  for (const s of sums.values()) {
    if (s.delta === 0n) continue;
    out.changes.push({ asset: s.asset, standard: s.standard, tokenId: s.tokenId, delta: s.delta.toString(), counterparty: s.with.size === 1 ? [...s.with][0] : undefined });
  }
  // Outgoing first, then incoming.
  out.changes.sort((a, b) => (BigInt(a.delta) < 0n ? 0 : 1) - (BigInt(b.delta) < 0n ? 0 : 1));
  return out;
}

/** Contract addresses whose symbol / decimals the caller should look up. */
export function tokensToLookUp(sim: SimResult): string[] {
  const set = new Set<string>();
  for (const c of sim.changes) if (c.standard !== "native") set.add(c.asset);
  for (const a of sim.approvals) set.add(a.token);
  return [...set];
}

export interface SimLine {
  direction: "out" | "in" | "approve";
  text: string;
  asset: string;
}

export interface SimExplanation {
  verdict: Verdict;
  title: string;
  lines: SimLine[];
  flags: Flag[];
}

function assetName(addr: string, tokens: Record<string, TokenInfo>, chainId?: number): string {
  const t = tokens[addr.toLowerCase()];
  return t?.symbol || t?.name || knownContract(addr, chainId)?.label || shortAddress(addr);
}

function amountText(c: AssetChange, tokens: Record<string, TokenInfo>, nativeSymbol: string, chainId?: number): string {
  const abs = BigInt(c.delta) < 0n ? -BigInt(c.delta) : BigInt(c.delta);
  if (c.standard === "native") return `${formatAmount(abs, 18)} ${nativeSymbol}`;
  const name = assetName(c.asset, tokens, chainId);
  if (c.standard === "erc721") return `${name} #${c.tokenId}`;
  if (c.standard === "erc1155") return `${abs.toString()} × ${name} #${c.tokenId}`;
  const d = tokens[c.asset.toLowerCase()]?.decimals;
  return d === undefined ? `${abs.toString()} units of ${name} (decimals unknown)` : `${formatAmount(abs, d)} ${name}`;
}

function spenderText(a: string, chainId?: number): string {
  const k = knownContract(a, chainId);
  return k ? `${k.label} (${shortAddress(a)})` : shortAddress(a);
}

/** Plain-words result of a simulation, with flags for the patterns drains use. */
export function explainSimulation(sim: SimResult, opts: { tokens?: Record<string, TokenInfo>; nativeSymbol?: string; chainId?: number } = {}): SimExplanation {
  const tokens = opts.tokens ?? {};
  const native = opts.nativeSymbol ?? "ETH";
  const flags: Flag[] = [];
  const lines: SimLine[] = [];

  if (!sim.ok) {
    flags.push({ id: "sim-reverts", severity: "warning", title: "This transaction would fail", detail: `Run against the current chain state it reverts: ${sim.revert}. A failed transaction still costs gas.` });
    return { verdict: verdictOf(flags), title: "Would fail", lines, flags };
  }

  for (const c of sim.changes) {
    const out = BigInt(c.delta) < 0n;
    const who = c.counterparty ? ` ${out ? "to" : "from"} ${spenderText(c.counterparty, opts.chainId)}` : "";
    lines.push({ direction: out ? "out" : "in", text: `${out ? "You send" : "You receive"} ${amountText(c, tokens, native, opts.chainId)}${who}`, asset: c.asset });
  }
  for (const a of sim.approvals) {
    const name = assetName(a.token, tokens, opts.chainId);
    const spender = spenderText(a.spender, opts.chainId);
    if (a.standard === "nft-all") {
      if (a.amount === "true") {
        lines.push({ direction: "approve", text: `${spender} can move all your ${name} NFTs`, asset: a.token });
        flags.push({ id: "sim-approval-all", severity: "danger", title: `Hands over every ${name} NFT`, detail: `${spender} gets control of every NFT you hold in this collection, now and later. This is how most NFT drains start.` });
      } else {
        lines.push({ direction: "approve", text: `${spender} loses access to your ${name} NFTs`, asset: a.token });
      }
    } else if (a.standard === "erc721") {
      lines.push({ direction: "approve", text: `${spender} can move ${name} #${a.amount}`, asset: a.token });
    } else {
      const raw = BigInt(a.amount);
      if (raw === 0n) {
        lines.push({ direction: "approve", text: `Removes ${spender}'s access to your ${name}`, asset: a.token });
        continue;
      }
      const d = tokens[a.token.toLowerCase()]?.decimals;
      const amount = isUnlimited(raw, 160) ? "unlimited" : d === undefined ? `${raw.toString()} units of` : formatAmount(raw, d);
      lines.push({ direction: "approve", text: `${spender} can spend ${amount} ${name}`, asset: a.token });
      if (amount === "unlimited" && !knownContract(a.spender, opts.chainId)) {
        flags.push({ id: "sim-unlimited-approval", severity: "warning", title: `Unlimited ${name} approval to an unknown address`, detail: `${spender} could take all your ${name} at any time, even later. Approve only the amount you need.` });
      }
    }
  }

  const outs = sim.changes.filter((c) => BigInt(c.delta) < 0n);
  const ins = sim.changes.filter((c) => BigInt(c.delta) > 0n);
  if (outs.length > 0 && ins.length === 0) {
    const several = outs.length > 1;
    flags.push({
      id: "sim-nothing-back",
      severity: several ? "danger" : "info",
      title: several ? "Sends several assets and you get nothing back" : "You get nothing back",
      detail: several
        ? "One signature moves more than one of your assets out, with nothing in return. Drainers bundle transfers like this."
        : "This is a plain payment or transfer. Check the recipient before you sign.",
    });
  }
  if (sim.changes.length === 0 && sim.approvals.length === 0) {
    lines.push({ direction: "in", text: "No token or ETH moves in or out of your wallet.", asset: NATIVE });
  }

  const verdict = verdictOf(flags);
  const title = verdict === "danger" ? "Look closely before you sign" : outs.length || ins.length || sim.approvals.length ? "What changes in your wallet" : "No balance changes";
  return { verdict, title, lines, flags };
}

export function isSimulatable(tx: Partial<SimTx>): tx is SimTx {
  return !!tx.from && isAddress(tx.from, { strict: false }) && (!tx.to || isAddress(tx.to, { strict: false }));
}
