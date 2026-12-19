import "server-only";
import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { chainById, MULTICALL3 } from "@morblet/core";

/** Private RPCs first (RPC_URLS_<chainId>, comma-separated), public ones last. */
export function rpcUrlsFor(chainId: number): string[] {
  const chain = chainById(chainId);
  if (!chain) throw new Error(`Unsupported chain ${chainId}`);
  const extra = (process.env[`RPC_URLS_${chainId}`] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return [...extra, ...chain.publicRpcs];
}

const QUOTA = /(capacity|rate limit|exceeded|too many requests|request limit)/i;

/** viem transport that also fails over on HTTP 200 quota errors. */
function quotaAwareFetch(): typeof fetch {
  return async (input, init) => {
    const res = await fetch(input, init);
    if (res.status === 200) {
      const text = await res.clone().text();
      if (QUOTA.test(text) && /"error"/.test(text)) {
        return new Response(text, { status: 429, headers: res.headers });
      }
    }
    return res;
  };
}

const clients = new Map<number, PublicClient>();

export function publicClient(chainId: number): PublicClient {
  const hit = clients.get(chainId);
  if (hit) return hit;
  const chain = chainById(chainId)!;
  const transports = rpcUrlsFor(chainId).map((u) =>
    http(u, { retryCount: 0, timeout: 10_000, batch: { batchSize: 50, wait: 10 }, fetchFn: quotaAwareFetch() }),
  );
  const client = createPublicClient({
    chain: { ...chain.viem, contracts: { ...chain.viem.contracts, multicall3: { address: MULTICALL3 as `0x${string}` } } },
    transport: fallback(transports, { retryCount: 2, retryDelay: 400 }),
  }) as PublicClient;
  clients.set(chainId, client);
  return client;
}

const multicallOk = new Map<number, boolean>();

/** Whether Multicall3 is deployed on this chain (cached per instance). */
export async function hasMulticall(chainId: number): Promise<boolean> {
  const known = multicallOk.get(chainId);
  if (known !== undefined) return known;
  const code = await publicClient(chainId).getCode({ address: MULTICALL3 as `0x${string}` }).catch(() => undefined);
  const ok = !!code && code !== "0x";
  multicallOk.set(chainId, ok);
  return ok;
}

export interface ReadCall {
  address: `0x${string}`;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
}

/** Batched contract reads that never throw: failed calls come back as undefined. */
export async function readMany<T = unknown>(chainId: number, calls: ReadCall[]): Promise<(T | undefined)[]> {
  if (!calls.length) return [];
  const client = publicClient(chainId);
  if (await hasMulticall(chainId)) {
    const out: (T | undefined)[] = [];
    for (let i = 0; i < calls.length; i += 300) {
      const chunk = calls.slice(i, i + 300);
      const res = await client.multicall({ contracts: chunk as never, allowFailure: true, batchSize: 4096 });
      for (const r of res as { status: string; result?: unknown }[]) out.push(r.status === "success" ? (r.result as T) : undefined);
    }
    return out;
  }
  return Promise.all(calls.map((c) => client.readContract(c as never).then((r) => r as T).catch(() => undefined)));
}

/** The node answered with an error about the request itself (revert, insufficient funds). */
export class RpcAnswerError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
  }
}

/**
 * One JSON-RPC call with failover across this chain's RPCs. Moves to the next RPC on network errors,
 * HTTP 429/5xx, quota errors, and "method not found" (not every node supports every method).
 * A normal error (like a revert) is returned as the result's error, not retried.
 */
export async function rpcRequest(chainId: number, method: string, params: unknown[]): Promise<unknown> {
  let lastErr = "no RPC answered";
  for (const url of rpcUrlsFor(chainId)) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(12_000),
        cache: "no-store",
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = `HTTP ${res.status}`;
        continue;
      }
      const text = await res.text();
      let body: { result?: unknown; error?: { code?: number; message?: string } };
      try {
        body = JSON.parse(text);
      } catch {
        lastErr = `bad response (HTTP ${res.status})`;
        continue;
      }
      if (body.error) {
        const msg = body.error.message ?? "";
        if (body.error.code === -32601 || /not (found|supported|available)|does not exist|unsupported/i.test(msg) || QUOTA.test(msg) || body.error.code === -32005) {
          lastErr = msg || `error ${body.error.code}`;
          continue;
        }
        throw new RpcAnswerError(msg || "RPC error", body.error.code);
      }
      return body.result;
    } catch (e) {
      if (e instanceof RpcAnswerError) throw e;
      lastErr = (e as Error).message;
    }
  }
  throw new Error(`Chain could not be read (${lastErr})`);
}
