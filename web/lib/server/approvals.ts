import "server-only";
import { erc20Abi, getAddress, parseAbi, type Hex } from "viem";
import {
  decodeCall,
  delegateFromCode,
  knownContract,
  PERMIT2,
  rateApproval,
  scoreHealth,
  type ApprovalKind,
  type ApprovalStatus,
  type DecodedCall,
  type HealthReport,
  type RatedApproval,
} from "@morblet/core";
import { SourceError, addressMeta, listOutgoingTxs } from "./explorer";
import { publicClient, readMany } from "./rpc";

const APPROVE_SELECTORS = new Set(["0x095ea7b3", "0x39509351", "0xa22cb465", "0x87517c45"]);

/** Permit2 spenders worth checking for every token approved to Permit2 (Uniswap routers). */
const PERMIT2_SPENDERS = ["0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad", "0x66a9893cc07d91d95644aedd05d03f95e1dba8af", "0x6ff5693b99212da76ad316178a184ab56d299b43"];

const NFT_ABI = parseAbi([
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function getApproved(uint256 tokenId) view returns (address)",
  "function name() view returns (string)",
]);
const PERMIT2_ABI = parseAbi(["function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)"]);

interface Candidate {
  kind: ApprovalKind;
  token: string;
  spender: string;
  tokenId?: string;
  lastTime: number;
  txHash: string;
}

/** Walks a decoded call tree and returns every approval it grants. */
function approvalsIn(call: DecodedCall, fallbackTo: string | null): { kind: ApprovalKind; token: string; spender: string; tokenId?: string }[] {
  const out: { kind: ApprovalKind; token: string; spender: string; tokenId?: string }[] = [];
  const to = (call.to ?? fallbackTo ?? "").toLowerCase();
  const fn = call.functionName;
  if ((fn === "approve" || fn === "increaseAllowance") && call.args.length === 2) {
    const spender = call.args[0]!.value.toLowerCase();
    out.push({ kind: "erc20", token: to, spender, tokenId: call.args[1]!.value });
  } else if (fn === "approve" && call.args.length === 4) {
    out.push({ kind: "permit2", token: call.args[0]!.value.toLowerCase(), spender: call.args[1]!.value.toLowerCase() });
  } else if (fn === "setApprovalForAll") {
    out.push({ kind: "nft-all", token: to, spender: call.args[0]!.value.toLowerCase() });
  }
  for (const n of call.nested) out.push(...approvalsIn(n, n.to ?? fallbackTo));
  return out;
}

export interface ApprovalsResult {
  chainId: number;
  address: string;
  approvals: RatedApproval[];
  delegate: string | null;
  health: HealthReport;
  txsChecked: number;
  historyComplete: boolean;
  /** Approvals whose current state could not be read. */
  unreadable: number;
  source: string;
  checkedAt: number;
}

const cache = new Map<string, { at: number; value: ApprovalsResult }>();

export async function getApprovals(chainId: number, owner: string, lookalikes = 0): Promise<ApprovalsResult> {
  const address = getAddress(owner);
  const key = `${chainId}:${address}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 45_000) return { ...hit.value, health: scoreHealth({ approvals: hit.value.approvals, delegate: hit.value.delegate, lookalikes }) };

  const client = publicClient(chainId);
  const [history, code] = await Promise.all([listOutgoingTxs(chainId, address), client.getCode({ address }).catch(() => undefined)]);
  const delegate = delegateFromCode(code ?? null);

  // 1. Every approval the wallet ever sent, newest event per pair wins.
  const seen = new Map<string, Candidate>();
  for (const tx of history.items) {
    if (!tx.ok || !tx.input || tx.input.length < 10) continue;
    const sel = tx.input.slice(0, 10).toLowerCase();
    const maybeBatch = !APPROVE_SELECTORS.has(sel);
    let call: DecodedCall;
    try {
      call = decodeCall({ data: tx.input as Hex, to: tx.to ?? undefined, chainId });
    } catch {
      continue;
    }
    if (maybeBatch && !call.nested.length) continue;
    for (const a of approvalsIn(call, tx.to)) {
      if (!/^0x[0-9a-f]{40}$/.test(a.token) || !/^0x[0-9a-f]{40}$/.test(a.spender)) continue;
      const k = `${a.kind}:${a.token}:${a.spender}`;
      if (!seen.has(k)) seen.set(k, { ...a, lastTime: tx.timestamp, txHash: tx.hash }); // history is newest first
    }
  }
  const candidates = [...seen.values()].slice(0, 400);

  // Tokens approved to Permit2 may also carry Permit2 allowances set by signature.
  const permit2Tokens = new Set(candidates.filter((c) => c.kind === "erc20" && c.spender === PERMIT2).map((c) => c.token));
  for (const token of permit2Tokens) {
    for (const spender of PERMIT2_SPENDERS) {
      const k = `permit2:${token}:${spender}`;
      if (!seen.has(k)) candidates.push({ kind: "permit2", token, spender, lastTime: 0, txHash: "" });
    }
  }

  // 2. Current state on-chain.
  const reads = candidates.flatMap((c): (Record<string, unknown> | null)[] => {
    const t = c.token as `0x${string}`;
    if (c.kind === "erc20") {
      return [
        { address: t, abi: erc20Abi, functionName: "allowance", args: [address, c.spender] },
        // ERC-721 approve(to, tokenId) shares the ERC-20 selector; check it as an NFT too.
        { address: t, abi: NFT_ABI, functionName: "getApproved", args: [BigInt(c.tokenId ?? "0") < 2n ** 255n ? BigInt(c.tokenId ?? "0") : 0n] },
      ];
    }
    if (c.kind === "nft-all") return [{ address: t, abi: NFT_ABI, functionName: "isApprovedForAll", args: [address, c.spender] }, null];
    return [{ address: PERMIT2 as `0x${string}`, abi: PERMIT2_ABI, functionName: "allowance", args: [address, c.token, c.spender] }, null];
  });
  const flat = reads.filter((r): r is NonNullable<typeof r> => r !== null);
  const results = await readMany(chainId, flat as never);
  let ri = 0;
  const live: ApprovalStatus[] = [];
  let unreadable = 0;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    const r1 = results[ri++];
    const r2 = c.kind === "erc20" ? results[ri++] : undefined;
    let status: ApprovalStatus | null = null;
    const base = { token: c.token, spender: c.spender, lastBlock: 0, lastTime: c.lastTime || undefined, txHash: c.txHash || undefined, spenderType: "unknown" as const };
    if (c.kind === "erc20") {
      if (typeof r1 === "bigint") {
        if (r1 > 0n) status = { ...base, kind: "erc20", allowance: r1 };
      } else if (typeof r2 === "string" && r2.toLowerCase() === c.spender) {
        status = { ...base, kind: "nft-single", tokenId: c.tokenId, allowance: 1n };
      }
    } else if (c.kind === "nft-all") {
      if (r1 === true) status = { ...base, kind: "nft-all", allowance: 1n };
    } else if (Array.isArray(r1)) {
      const [amount, expiration] = r1 as [bigint, number];
      if (amount > 0n && Number(expiration) * 1000 > Date.now()) status = { ...base, kind: "permit2", allowance: amount, expiration: Number(expiration) };
    }
    if (status) live.push(status);
    else if (r1 === undefined && !(c.kind === "erc20" && typeof r2 === "string")) unreadable++;
  }
  // Never report "no approvals" when the chain simply could not be read.
  if (candidates.length && unreadable === candidates.length) throw new SourceError("The chain would not give up its approvals just now. Retry in a minute.");

  // 3. Token and spender details.
  const tokens = [...new Set(live.map((a) => a.token))];
  const meta = await readMany(
    chainId,
    tokens.flatMap((t) => [
      { address: t as `0x${string}`, abi: erc20Abi, functionName: "symbol" },
      { address: t as `0x${string}`, abi: erc20Abi, functionName: "decimals" },
      { address: t as `0x${string}`, abi: NFT_ABI, functionName: "name" },
    ]),
  );
  const tokenInfo = new Map(tokens.map((t, i) => [t, { symbol: meta[i * 3] as string | undefined, decimals: meta[i * 3 + 1] as number | undefined, name: meta[i * 3 + 2] as string | undefined }]));

  const spenders = [...new Set(live.map((a) => a.spender))];
  const spenderInfo = new Map<string, { type: ApprovalStatus["spenderType"]; name?: string }>();
  await Promise.all(
    spenders.map(async (s) => {
      if (knownContract(s, chainId)) return spenderInfo.set(s, { type: "contract-verified" });
      const [codeS, m] = await Promise.all([client.getCode({ address: s as `0x${string}` }).catch(() => undefined), spenders.length <= 60 ? addressMeta(chainId, s) : Promise.resolve(undefined)]);
      const isContract = codeS !== undefined ? !!codeS && codeS !== "0x" && !delegateFromCode(codeS) : m?.isContract;
      if (isContract === undefined) return spenderInfo.set(s, { type: "unknown", name: m?.name });
      if (!isContract) return spenderInfo.set(s, { type: "eoa" });
      spenderInfo.set(s, { type: m?.isVerified === false ? "contract-unverified" : m?.isVerified ? "contract-verified" : "unknown", name: m?.name });
    }),
  );

  const now = Math.floor(Date.now() / 1000);
  const approvals = live
    .map((a) => {
      const t = tokenInfo.get(a.token);
      const s = spenderInfo.get(a.spender);
      return rateApproval(
        { ...a, tokenSymbol: t?.symbol, tokenDecimals: typeof t?.decimals === "number" ? t.decimals : undefined, tokenName: t?.name, spenderType: s?.type ?? "unknown", spenderName: s?.name, spenderLabel: s?.name },
        chainId,
        now,
      );
    })
    .sort((x, y) => ({ danger: 0, warning: 1, info: 2 })[x.risk] - ({ danger: 0, warning: 1, info: 2 })[y.risk]);

  const value: ApprovalsResult = {
    chainId,
    address,
    approvals,
    delegate,
    health: scoreHealth({ approvals, delegate, lookalikes }),
    txsChecked: history.items.length,
    historyComplete: history.complete,
    unreadable,
    source: history.source,
    checkedAt: Date.now(),
  };
  if (!unreadable) cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return value;
}
