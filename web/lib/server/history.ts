import "server-only";
import { getAddress } from "viem";
import { findLookalikes, type LookalikeMatch } from "@morblet/core";
import { listOutgoingTxs, listTokenTransfers } from "./explorer";

export interface PoisonReport {
  chainId: number;
  address: string;
  /** Addresses this wallet really sent value to (from its own transactions). */
  trusted: { address: string; count: number; lastTime: number }[];
  lookalikes: (LookalikeMatch & { seenAt: number; hash: string; zeroValue: boolean })[];
  zeroValueTransfers: number;
  transfersChecked: number;
  complete: boolean;
  source: string;
  checkedAt: number;
}

const cache = new Map<string, { at: number; value: PoisonReport }>();

export async function getPoisonReport(chainId: number, owner: string): Promise<PoisonReport> {
  const address = getAddress(owner);
  const key = `${chainId}:${address}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 45_000) return hit.value;
  const me = address.toLowerCase();

  const [txs, transfers] = await Promise.all([listOutgoingTxs(chainId, address, 1000), listTokenTransfers(chainId, address, 1000)]);

  // Trusted: recipients of native sends and token transfers the wallet signed itself.
  const myTxHashes = new Set(txs.items.filter((t) => t.ok).map((t) => t.hash.toLowerCase()));
  const trusted = new Map<string, { count: number; lastTime: number }>();
  const bump = (a: string, t: number) => {
    const k = a.toLowerCase();
    const cur = trusted.get(k) ?? { count: 0, lastTime: 0 };
    trusted.set(k, { count: cur.count + 1, lastTime: Math.max(cur.lastTime, t) });
  };
  for (const t of txs.items) {
    if (t.ok && t.to && t.value > 0n && (t.input === "0x" || t.input === "")) bump(t.to, t.timestamp);
  }
  for (const tr of transfers.items) {
    if (tr.from.toLowerCase() === me && myTxHashes.has(tr.hash.toLowerCase()) && tr.value !== "0" && tr.to.toLowerCase() !== me) bump(tr.to, tr.timestamp);
  }

  // Candidates: every other address that shows up in token transfer history.
  const seen = new Map<string, { at: number; hash: string; zero: boolean }>();
  let zeroValueTransfers = 0;
  for (const tr of transfers.items) {
    const zero = tr.value === "0";
    if (zero && !myTxHashes.has(tr.hash.toLowerCase())) zeroValueTransfers++;
    for (const a of [tr.from, tr.to]) {
      const k = a.toLowerCase();
      if (k === me || trusted.has(k)) continue;
      if (!seen.has(k)) seen.set(k, { at: tr.timestamp, hash: tr.hash, zero });
    }
  }
  const trustedList = [...trusted.entries()].map(([a, v]) => ({ address: getAddress(a), ...v })).sort((x, y) => y.lastTime - x.lastTime);
  const matches = findLookalikes([...seen.keys()], [...trusted.keys(), me]).map((m) => {
    const s = seen.get(m.address.toLowerCase())!;
    return { ...m, address: getAddress(m.address), lookalikeOf: getAddress(m.lookalikeOf), seenAt: s.at, hash: s.hash, zeroValue: s.zero };
  });

  const value: PoisonReport = {
    chainId,
    address,
    trusted: trustedList.slice(0, 200),
    lookalikes: matches.slice(0, 100),
    zeroValueTransfers,
    transfersChecked: transfers.items.length,
    complete: transfers.complete && txs.complete,
    source: transfers.source,
    checkedAt: Date.now(),
  };
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return value;
}
