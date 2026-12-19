import { encodeFunctionData, getAddress, isAddress, keccak256, parseAbi, stringToHex, toHex, zeroAddress, type Hex } from "viem";
import type { ApprovalKind } from "../health/health";
import { PERMIT2 } from "../known";
import { formatAmount } from "../util/format";

/**
 * Sweeper Rescue: move tokens out of a wallet whose key leaked and is watched by a sweeper bot.
 *
 * The bot empties any ETH that arrives, so a normal gas top-up never works. Instead every step goes
 * into one private bundle that a block builder includes all together or not at all:
 *   1. (if the wallet runs sweeper code) the sponsor clears the EIP-7702 delegation, paying the gas
 *   2. the sponsor sends exactly the gas the wallet needs
 *   3. the wallet revokes approvals (Panic Button order: revokes first)
 *   4. the wallet sends each token to the safe destination
 *   5. the sponsor sends what is left back to the destination
 * Bundles go through a private relay, so the bot never sees step 2 before step 4 lands.
 *
 * Keys never come here: this module only builds unsigned transactions; the browser signs them.
 */

export interface RescueRelay {
  name: string;
  url: string;
  /** How many future blocks the bundle is offered for. */
  blocks: number;
}

/** Chains with a public private-bundle relay. Others have no atomic bundles: rescue is not offered there. */
export const RESCUE_RELAYS: Readonly<Record<number, RescueRelay>> = {
  1: { name: "Flashbots", url: "https://relay.flashbots.net", blocks: 5 },
};

export function rescueRelay(chainId: number): RescueRelay | null {
  return RESCUE_RELAYS[chainId] ?? null;
}

/** Relay methods the server may forward. Nothing else. */
export const RELAY_METHODS: ReadonlySet<string> = new Set(["eth_callBundle", "eth_sendBundle"]);

export interface RescueToken {
  token: string;
  symbol?: string;
  decimals?: number;
  balance: bigint;
}

export interface RescueRevoke {
  kind: ApprovalKind;
  token: string;
  spender: string;
  tokenId?: string;
  label?: string;
}

export interface RescueInput {
  chainId: number;
  compromised: string;
  destination: string;
  sponsor: string;
  compromisedNonce: number;
  sponsorNonce: number;
  sponsorBalance: bigint;
  baseFee: bigint;
  priorityFee: bigint;
  /** The compromised wallet runs EIP-7702 code (a sweeper forwards ETH the moment it arrives). */
  delegated: boolean;
  revokes: RescueRevoke[];
  tokens: RescueToken[];
  /** Gas estimates per step, same order as revokes / tokens. Missing entries use safe defaults. */
  gas?: { revokes?: (bigint | undefined)[]; tokens?: (bigint | undefined)[] };
}

export type Signer = "sponsor" | "compromised";

export interface RescueTx {
  signer: Signer;
  label: string;
  kind: "clear-delegation" | "fund" | "revoke" | "token" | "refund";
  chainId: number;
  nonce: number;
  to: `0x${string}`;
  value: bigint;
  data: Hex;
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  /** Only for clear-delegation: the compromised wallet signs an authorization to address(0) with this nonce. */
  authorizationNonce?: number;
}

export interface RescuePlan {
  ok: boolean;
  error?: string;
  txs: RescueTx[];
  maxFeePerGas: bigint;
  /** ETH the sponsor sends to the compromised wallet for gas. */
  funding: bigint;
  /** Most the whole bundle can cost the sponsor (funding + its own gas), at the max fee. */
  sponsorCost: bigint;
  /** ETH the sponsor must hold before the bundle. */
  sponsorNeeds: bigint;
  refund: bigint;
}

export const RESCUE_GAS = {
  transfer: 21_000n,
  clearDelegation: 21_000n + 25_000n + 10_000n,
  revoke: 70_000n,
  token: 100_000n,
  /** Estimates are raised by this percentage. */
  bufferPct: 30n,
};

const ERC20 = parseAbi(["function approve(address spender, uint256 amount) returns (bool)", "function transfer(address to, uint256 amount) returns (bool)"]);
const ERC721 = parseAbi(["function approve(address to, uint256 tokenId)", "function setApprovalForAll(address operator, bool approved)"]);
const P2 = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]);

export function revokeData(r: RescueRevoke): { to: `0x${string}`; data: Hex } {
  const spender = getAddress(r.spender);
  const token = getAddress(r.token);
  switch (r.kind) {
    case "erc20":
      return { to: token, data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [spender, 0n] }) };
    case "nft-all":
      return { to: token, data: encodeFunctionData({ abi: ERC721, functionName: "setApprovalForAll", args: [spender, false] }) };
    case "nft-single":
      return { to: token, data: encodeFunctionData({ abi: ERC721, functionName: "approve", args: [zeroAddress, BigInt(r.tokenId ?? "0")] }) };
    case "permit2":
      return { to: getAddress(PERMIT2), data: encodeFunctionData({ abi: P2, functionName: "approve", args: [token, spender, 0n, 0] }) };
  }
}

const withBuffer = (g: bigint | undefined, fallback: bigint) => (g && g > 0n ? (g * (100n + RESCUE_GAS.bufferPct)) / 100n : fallback);

export function planRescue(input: RescueInput): RescuePlan {
  const empty = { txs: [], maxFeePerGas: 0n, funding: 0n, sponsorCost: 0n, sponsorNeeds: 0n, refund: 0n };
  const fail = (error: string): RescuePlan => ({ ok: false, error, ...empty });
  if (!rescueRelay(input.chainId)) return fail("Rescue needs a private bundle relay, and this chain has none.");
  for (const [name, a] of [["compromised wallet", input.compromised], ["destination", input.destination], ["sponsor", input.sponsor]] as const) {
    if (!isAddress(a, { strict: false })) return fail(`The ${name} is not a valid address.`);
  }
  const c = input.compromised.toLowerCase();
  const d = input.destination.toLowerCase();
  const s = input.sponsor.toLowerCase();
  if (d === c) return fail("The destination must be a different wallet from the compromised one.");
  if (s === c) return fail("The sponsor must be a different wallet from the compromised one.");
  if (!input.tokens.length && !input.revokes.length) return fail("Pick at least one token to move or approval to revoke.");
  if (input.baseFee <= 0n) return fail("The current base fee could not be read.");
  if (input.tokens.some((t) => t.balance <= 0n)) return fail("Every token to move must have a balance.");

  const priority = input.priorityFee > 0n ? input.priorityFee : 2_000_000_000n;
  // Twice the base fee covers six full blocks of base-fee rises (12.5% each), longer than the bundle is offered.
  const maxFeePerGas = input.baseFee * 2n + priority;
  const fees = { chainId: input.chainId, maxFeePerGas, maxPriorityFeePerGas: priority };
  const txs: RescueTx[] = [];
  let sponsorNonce = input.sponsorNonce;
  let compromisedNonce = input.compromisedNonce;

  if (input.delegated) {
    // The authorization uses the wallet's current nonce and bumps it, so the wallet's own txs start one later.
    txs.push({ ...fees, signer: "sponsor", kind: "clear-delegation", label: "Clear the sweeper code (EIP-7702) on the compromised wallet", nonce: sponsorNonce++, to: getAddress(input.sponsor), value: 0n, data: "0x", gas: RESCUE_GAS.clearDelegation, authorizationNonce: compromisedNonce++ });
  }

  const own: RescueTx[] = [];
  input.revokes.forEach((r, i) => {
    const { to, data } = revokeData(r);
    own.push({ ...fees, signer: "compromised", kind: "revoke", label: `Revoke ${r.label ?? `${r.token.slice(0, 8)}… → ${r.spender.slice(0, 8)}…`}`, nonce: 0, to, value: 0n, data, gas: withBuffer(input.gas?.revokes?.[i], RESCUE_GAS.revoke) });
  });
  input.tokens.forEach((t, i) => {
    const amount = t.decimals !== undefined ? `${formatAmount(t.balance, t.decimals)} ${t.symbol ?? ""}`.trim() : `${t.balance} units`;
    own.push({
      ...fees,
      signer: "compromised",
      kind: "token",
      label: `Send ${amount} to the destination`,
      nonce: 0,
      to: getAddress(t.token),
      value: 0n,
      data: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [getAddress(input.destination), t.balance] }),
      gas: withBuffer(input.gas?.tokens?.[i], RESCUE_GAS.token),
    });
  });
  const ownGas = own.reduce((n, t) => n + t.gas, 0n);
  const funding = ownGas * maxFeePerGas;

  txs.push({ ...fees, signer: "sponsor", kind: "fund", label: `Send ${formatAmount(funding, 18, 6)} ETH for gas to the compromised wallet`, nonce: sponsorNonce++, to: getAddress(input.compromised), value: funding, data: "0x", gas: RESCUE_GAS.transfer });
  for (const t of own) txs.push({ ...t, nonce: compromisedNonce++ });

  const sponsorGas = txs.filter((t) => t.signer === "sponsor").reduce((n, t) => n + t.gas, 0n) + RESCUE_GAS.transfer;
  const sponsorCost = funding + sponsorGas * maxFeePerGas;
  if (input.sponsorBalance < sponsorCost) {
    return { ok: false, error: `The sponsor needs at least ${formatAmount(sponsorCost, 18, 6)} ETH. It holds ${formatAmount(input.sponsorBalance, 18, 6)} ETH.`, txs, maxFeePerGas, funding, sponsorCost, sponsorNeeds: sponsorCost, refund: 0n };
  }
  const refund = input.sponsorBalance - sponsorCost;
  if (refund > 0n) {
    txs.push({ ...fees, signer: "sponsor", kind: "refund", label: `Send the sponsor's remaining ${formatAmount(refund, 18, 6)} ETH to the destination`, nonce: sponsorNonce++, to: getAddress(input.destination), value: refund, data: "0x", gas: RESCUE_GAS.transfer });
  }
  return { ok: true, txs, maxFeePerGas, funding, sponsorCost, sponsorNeeds: sponsorCost, refund };
}

/** The message a Flashbots auth key signs (EIP-191) for the X-Flashbots-Signature header: keccak256 of the body, as a hex string. */
export function flashbotsMessage(body: string): Hex {
  return keccak256(stringToHex(body));
}

/** JSON-RPC body for eth_callBundle (simulate) or eth_sendBundle (submit) against a target block. */
export function bundleBody(method: "eth_callBundle" | "eth_sendBundle", signed: Hex[], targetBlock: bigint, id = 1): string {
  const params = method === "eth_callBundle" ? [{ txs: signed, blockNumber: toHex(targetBlock), stateBlockNumber: "latest" }] : [{ txs: signed, blockNumber: toHex(targetBlock) }];
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

/** Checks a bundle request body before the server forwards it to a relay. Returns the parsed request or an error. */
export function checkRelayBody(raw: unknown): { ok: true; method: string } | { ok: false; error: string } {
  if (typeof raw !== "string" || raw.length > 512_000) return { ok: false, error: "Bundle too large." };
  let body: { jsonrpc?: unknown; method?: unknown; params?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Bundle is not JSON." };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Send one JSON-RPC request." };
  if (typeof body.method !== "string" || !RELAY_METHODS.has(body.method)) return { ok: false, error: "Method not allowed." };
  const p = Array.isArray(body.params) ? (body.params[0] as { txs?: unknown; blockNumber?: unknown } | undefined) : undefined;
  if (!p || !Array.isArray(p.txs) || !p.txs.length || p.txs.length > 40) return { ok: false, error: "A bundle needs between 1 and 40 transactions." };
  if (!p.txs.every((t) => typeof t === "string" && /^0x[0-9a-fA-F]+$/.test(t))) return { ok: false, error: "Every transaction must be signed hex." };
  if (typeof p.blockNumber !== "string" || !/^0x[0-9a-fA-F]{1,16}$/.test(p.blockNumber)) return { ok: false, error: "Target block must be hex." };
  return { ok: true, method: body.method };
}

/** X-Flashbots-Signature header value: "<address>:<signature>". */
export function isFlashbotsHeader(v: string | null): boolean {
  return !!v && /^0x[0-9a-fA-F]{40}:0x[0-9a-fA-F]{130}$/.test(v);
}
