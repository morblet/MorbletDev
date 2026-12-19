import "server-only";
import { getAddress, isAddress } from "viem";
import { buildAutopsy, chainById, delegateFromCode, TOPIC_TRANSFER, victimFromTransfers, type AutopsyReport, type AutopsyTx } from "@morblet/core";
import { listOutgoingTxs, listTokenTransfers, type TransferLite } from "./explorer";
import { BadRequest } from "./http";
import { usdPrices } from "./prices";
import { publicClient, rpcRequest } from "./rpc";

export interface AutopsyResult extends AutopsyReport {
  target: string;
  targetKind: "address" | "tx";
  nativeSymbol: string;
  source: string;
  /** Both history lists were read to the end. */
  historyComplete: boolean;
  /** Receiving addresses whose onward transfers were read. */
  forwardsRead: number;
  checkedAt: number;
}

const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

/** "address" or "tx" for valid input, null otherwise. */
export function targetKind(raw: string): "address" | "tx" | null {
  const t = raw.trim();
  if (TX_HASH.test(t)) return "tx";
  if (isAddress(t, { strict: false })) return "address";
  return null;
}

interface RpcTx {
  hash: string;
  from: string;
  to: string | null;
  value: string;
  input: string;
}
interface RpcLog {
  address: string;
  topics: string[];
  data: string;
}

async function txByHash(chainId: number, hash: string): Promise<RpcTx | null> {
  return (await rpcRequest(chainId, "eth_getTransactionByHash", [hash])) as RpcTx | null;
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]!);
      }
    }),
  );
  return out;
}

const cache = new Map<string, { at: number; value: AutopsyResult }>();

export async function getAutopsy(chainId: number, rawTarget: string): Promise<AutopsyResult> {
  const chain = chainById(chainId);
  if (!chain) throw new BadRequest("Unsupported chain.");
  const target = rawTarget.trim();
  const kind = targetKind(target);
  if (!kind) throw new BadRequest("Expected a wallet address (0x and 40 characters) or a transaction hash (0x and 64 characters).");
  const key = `${chainId}:${target.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;

  // 1. The victim: the address itself, or the wallet that lost tokens in the pasted transaction.
  let victim: string;
  let focusHash: string | undefined;
  if (kind === "tx") {
    const [tx, receipt] = await Promise.all([txByHash(chainId, target), rpcRequest(chainId, "eth_getTransactionReceipt", [target]) as Promise<{ logs?: RpcLog[] } | null>]);
    if (!tx) throw new BadRequest(`Transaction not found on ${chain.name}. Check the chain.`);
    const transfers = (receipt?.logs ?? [])
      .filter((l) => l.topics?.[0]?.toLowerCase() === TOPIC_TRANSFER && l.topics.length >= 3)
      .map((l) => ({ from: `0x${l.topics[1]!.slice(-40)}`, to: `0x${l.topics[2]!.slice(-40)}` }));
    victim = getAddress(victimFromTransfers(transfers, tx.from));
    focusHash = target.toLowerCase();
  } else {
    victim = getAddress(target);
  }

  // 2. The wallet's own transactions, its token transfers and its current code.
  const [outgoing, transfers, code] = await Promise.all([
    listOutgoingTxs(chainId, victim, 1000),
    listTokenTransfers(chainId, victim, 1000),
    publicClient(chainId).getCode({ address: victim as `0x${string}` }).catch(() => undefined),
  ]);
  const me = victim.toLowerCase();
  const signed = new Set(outgoing.items.map((t) => t.hash.toLowerCase()));
  const toAutopsyTx = (t: { hash: string; from: string; to: string | null; value: bigint; input: string; ok: boolean; timestamp: number }): AutopsyTx => t;
  const transfersAll = transfers.items.map((t: TransferLite) => ({ hash: t.hash, token: t.token, symbol: t.tokenSymbol, decimals: t.decimals, type: t.tokenType, from: t.from, to: t.to, value: t.value, timestamp: t.timestamp }));

  // 3. The transactions that took tokens without the wallet signing (newest 25).
  const takenHashes = [...new Set(transfersAll.filter((t) => t.from.toLowerCase() === me && !signed.has(t.hash.toLowerCase()) && t.value !== "0").map((t) => t.hash.toLowerCase()))].slice(0, 25);
  if (focusHash && !signed.has(focusHash) && !takenHashes.includes(focusHash)) takenHashes.unshift(focusHash);
  const timeOf = new Map(transfersAll.map((t) => [t.hash.toLowerCase(), t.timestamp]));
  const drainTxs = (
    await mapLimit(takenHashes, 5, async (h) => {
      const t = await withTimeout(txByHash(chainId, h), 8000);
      return t ? { hash: t.hash, from: t.from, to: t.to, value: BigInt(t.value ?? "0"), input: t.input ?? "0x", ok: true, timestamp: timeOf.get(h) ?? 0 } : null;
    })
  ).filter((t): t is AutopsyTx => t !== null);

  const delegate = delegateFromCode(code ?? null);
  const base = { chainId, victim, outgoing: outgoing.items.map(toAutopsyTx), transfers: transfersAll, drainTxs, delegate, focusHash, nativeSymbol: chain.viem.nativeCurrency.symbol };
  const first = buildAutopsy(base);

  // 4. Where the funds went: onward transfers of the top receivers, then of their top destinations.
  const forwards: { address: string; transfers: typeof transfersAll; hop: number }[] = [];
  if (first.found && first.window) {
    const readOut = async (address: string, hop: number) => {
      const r = await withTimeout(listTokenTransfers(chainId, address, 200), 12_000);
      if (r) forwards.push({ address, hop, transfers: r.items.map((t) => ({ hash: t.hash, token: t.token, symbol: t.tokenSymbol, decimals: t.decimals, type: t.tokenType, from: t.from, to: t.to, value: t.value, timestamp: t.timestamp })) });
    };
    const hop1 = first.receivers.slice(0, 3).map((r) => r.address);
    await Promise.all(hop1.map((a) => readOut(a, 1)));
    const mid = buildAutopsy({ ...base, forwards });
    const hop2 = [...new Set(mid.flow.filter((e) => e.hop === 2).sort((a, b) => b.transfers - a.transfers).map((e) => e.to))].filter((a) => !hop1.includes(a) && a !== me).slice(0, 2);
    await Promise.all(hop2.map((a) => readOut(a, 2)));
  }

  const lossTokens = first.losses.filter((l) => l.standard === "erc20").map((l) => l.token);
  const prices = first.found ? await usdPrices(chainId, lossTokens, first.losses.some((l) => l.standard === "native")) : {};
  const report = buildAutopsy({ ...base, forwards, prices });

  const value: AutopsyResult = {
    ...report,
    target,
    targetKind: kind,
    nativeSymbol: chain.viem.nativeCurrency.symbol,
    source: transfers.source,
    historyComplete: outgoing.complete && transfers.complete,
    forwardsRead: forwards.length,
    checkedAt: Date.now(),
  };
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 300) cache.delete(cache.keys().next().value!);
  return value;
}
