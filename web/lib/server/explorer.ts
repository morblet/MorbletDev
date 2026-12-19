import "server-only";
import { chainById, type ChainInfo } from "@morblet/core";

export interface TxLite {
  hash: string;
  to: string | null;
  from: string;
  value: bigint;
  input: string;
  ok: boolean;
  timestamp: number;
}

export interface TransferLite {
  hash: string;
  token: string;
  tokenSymbol?: string;
  tokenType?: string;
  /** Token decimals as the explorer reports them (ERC-20). */
  decimals?: number;
  from: string;
  to: string;
  value: string;
  timestamp: number;
}

export class SourceError extends Error {}

function decimalsOf(v: string | null | undefined): number | undefined {
  const n = Number(v);
  return v !== null && v !== undefined && v !== "" && Number.isInteger(n) && n >= 0 && n <= 36 ? n : undefined;
}

const UA = "Mozilla/5.0 (compatible; MorbletBot/0.1)";

async function getJson(url: string, timeoutMs = 15_000): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": UA }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  const text = await res.text();
  if (!res.ok) throw new SourceError(`${new URL(url).host} answered ${res.status}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new SourceError(`${new URL(url).host} did not return JSON`);
  }
}

function etherscanKey(): string | undefined {
  return process.env.ETHERSCAN_API_KEY || undefined;
}

// ---------- Etherscan API v2 (needs a free key) ----------

async function etherscanList<T>(chain: ChainInfo, params: Record<string, string>, maxItems: number): Promise<T[]> {
  const key = etherscanKey()!;
  const out: T[] = [];
  const offset = Math.min(1000, maxItems);
  for (let page = 1; out.length < maxItems && page <= 10; page++) {
    const q = new URLSearchParams({ chainid: String(chain.id), ...params, page: String(page), offset: String(offset), sort: "desc", apikey: key });
    const j = (await getJson(`https://api.etherscan.io/v2/api?${q}`)) as { status: string; message: string; result: T[] | string };
    if (!Array.isArray(j.result)) {
      if (/no transactions found|no records/i.test(String(j.message) + String(j.result))) break;
      throw new SourceError(`Etherscan: ${String(j.result).slice(0, 120)}`);
    }
    out.push(...j.result);
    if (j.result.length < offset) break;
  }
  return out.slice(0, maxItems);
}

// ---------- Blockscout API v2 (no key) ----------

/** Total time one history list may take, so the whole request stays inside the serverless limit. */
const PAGE_BUDGET_MS = 18_000;

async function blockscoutPages<T>(chain: ChainInfo, path: string, query: Record<string, string>, maxItems: number): Promise<{ items: T[]; complete: boolean }> {
  const items: T[] = [];
  const deadline = Date.now() + PAGE_BUDGET_MS;
  let next: Record<string, unknown> | null = {};
  let pages = 0;
  while (next && items.length < maxItems && pages < 40) {
    const left = deadline - Date.now();
    // Keep what we have once the budget runs out; the result is marked incomplete ("latest only").
    if (pages > 0 && left < 1_500) break;
    const q = new URLSearchParams({ ...query, ...Object.fromEntries(Object.entries(next).map(([k, v]) => [k, String(v)])) });
    let j: { items?: T[]; next_page_params?: Record<string, unknown> | null };
    try {
      j = (await getJson(`${chain.blockscout}/api/v2${path}?${q}`, pages === 0 ? 15_000 : Math.min(15_000, left))) as typeof j;
    } catch (e) {
      if (pages === 0) throw e;
      break;
    }
    if (!Array.isArray(j.items)) {
      if (pages === 0) throw new SourceError(`${new URL(chain.blockscout).host} returned an unexpected response`);
      break;
    }
    items.push(...j.items);
    next = j.next_page_params ?? null;
    pages++;
  }
  return { items: items.slice(0, maxItems), complete: !next };
}

export interface ListResult<T> {
  items: T[];
  complete: boolean;
  source: string;
}

/** Outgoing transactions, newest first. */
export async function listOutgoingTxs(chainId: number, address: string, maxItems = 1500): Promise<ListResult<TxLite>> {
  const chain = chainById(chainId);
  if (!chain) throw new SourceError("Unsupported chain");
  const errors: string[] = [];
  if (etherscanKey() && chain.etherscanV2) {
    try {
      type E = { hash: string; to: string; from: string; value: string; input: string; isError: string; txreceipt_status: string; timeStamp: string };
      const rows = await etherscanList<E>(chain, { module: "account", action: "txlist", address, startblock: "0", endblock: "latest" }, maxItems * 2);
      const mine = rows.filter((r) => r.from.toLowerCase() === address.toLowerCase());
      return {
        items: mine.slice(0, maxItems).map((r) => ({ hash: r.hash, to: r.to || null, from: r.from, value: BigInt(r.value || "0"), input: r.input, ok: r.isError === "0" && r.txreceipt_status !== "0", timestamp: Number(r.timeStamp) })),
        complete: rows.length < maxItems * 2,
        source: "Etherscan",
      };
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  try {
    type B = { hash: string; to: { hash: string } | null; from: { hash: string }; value: string; raw_input: string; status: string | null; result: string; timestamp: string };
    const r = await blockscoutPages<B>(chain, `/addresses/${address}/transactions`, { filter: "from" }, maxItems);
    return {
      items: r.items.map((t) => ({ hash: t.hash, to: t.to?.hash ?? null, from: t.from.hash, value: BigInt(t.value || "0"), input: t.raw_input ?? "0x", ok: t.status === "ok", timestamp: Math.floor(Date.parse(t.timestamp) / 1000) })),
      complete: r.complete,
      source: "Blockscout",
    };
  } catch (e) {
    errors.push((e as Error).message);
  }
  throw new SourceError(`Transaction history could not be read (${errors.join("; ")})`);
}

/** Token transfers in and out, newest first. */
export async function listTokenTransfers(chainId: number, address: string, maxItems = 1000): Promise<ListResult<TransferLite>> {
  const chain = chainById(chainId);
  if (!chain) throw new SourceError("Unsupported chain");
  const errors: string[] = [];
  if (etherscanKey() && chain.etherscanV2) {
    try {
      type E = { hash: string; contractAddress: string; tokenSymbol: string; tokenDecimal?: string; from: string; to: string; value: string; timeStamp: string };
      const rows = await etherscanList<E>(chain, { module: "account", action: "tokentx", address, startblock: "0", endblock: "latest" }, maxItems);
      return {
        items: rows.map((r) => ({ hash: r.hash, token: r.contractAddress, tokenSymbol: r.tokenSymbol, tokenType: "ERC-20", decimals: decimalsOf(r.tokenDecimal), from: r.from, to: r.to, value: r.value, timestamp: Number(r.timeStamp) })),
        complete: rows.length < maxItems,
        source: "Etherscan",
      };
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  try {
    type B = { transaction_hash: string; token: { address_hash?: string; address?: string; symbol: string | null; type: string; decimals?: string | null }; from: { hash: string }; to: { hash: string }; total: { value?: string } | null; timestamp: string };
    const r = await blockscoutPages<B>(chain, `/addresses/${address}/token-transfers`, {}, maxItems);
    return {
      items: r.items.map((t) => ({
        hash: t.transaction_hash,
        token: t.token.address_hash ?? t.token.address ?? "",
        tokenSymbol: t.token.symbol ?? undefined,
        tokenType: t.token.type,
        decimals: decimalsOf(t.token.decimals),
        from: t.from.hash,
        to: t.to.hash,
        value: t.total?.value ?? "0",
        timestamp: Math.floor(Date.parse(t.timestamp) / 1000),
      })),
      complete: r.complete,
      source: "Blockscout",
    };
  } catch (e) {
    errors.push((e as Error).message);
  }
  throw new SourceError(`Token transfers could not be read (${errors.join("; ")})`);
}

export interface AddressMeta {
  isContract: boolean;
  isVerified?: boolean;
  name?: string;
}

/** Contract name and verification status from Blockscout. Undefined if it can't be read. */
export async function addressMeta(chainId: number, address: string): Promise<AddressMeta | undefined> {
  const chain = chainById(chainId);
  if (!chain) return undefined;
  try {
    const j = (await getJson(`${chain.blockscout}/api/v2/addresses/${address}`, 8000)) as { is_contract?: boolean; is_verified?: boolean; name?: string | null };
    if (typeof j.is_contract !== "boolean") return undefined;
    return { isContract: j.is_contract, isVerified: j.is_verified, name: j.name ?? undefined };
  } catch {
    return undefined;
  }
}
