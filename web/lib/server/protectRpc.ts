import { RPC_ALLOWED } from "./rpcAllow";

/**
 * What Protect RPC (/rpc/<chain>) forwards. Wallets need more read methods than the site's own proxy,
 * plus eth_sendRawTransaction, which is checked first. Nothing that signs, unlocks or debugs a node.
 */
export const PROTECT_FORWARD: ReadonlySet<string> = new Set([
  ...RPC_ALLOWED,
  "eth_getBlockByHash",
  "eth_getStorageAt",
  "eth_getLogs",
  "eth_syncing",
  "eth_blobBaseFee",
  "eth_createAccessList",
  "eth_simulateV1",
  "eth_getBlockTransactionCountByNumber",
  "eth_getBlockTransactionCountByHash",
  "eth_getTransactionByBlockNumberAndIndex",
  "eth_getTransactionByBlockHashAndIndex",
  "web3_clientVersion",
]);

/** Answered here without the chain. */
export const PROTECT_LOCAL: Record<string, unknown> = { eth_accounts: [], net_listening: true };

export const PROTECT_MAX_BATCH = 20;
export const PROTECT_LOGS_MAX_RANGE = 10_000n;

export type ProtectCall = { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown };

export type CallCheck = { ok: true; kind: "send" | "forward" | "local" } | { ok: false; code: number; message: string };

const BLOCK_HEX = /^0x[0-9a-fA-F]{1,16}$/;

/** Decides what to do with one JSON-RPC call before anything leaves the server. */
export function checkProtectCall(c: ProtectCall): CallCheck {
  if (!c || typeof c !== "object" || typeof c.method !== "string") return { ok: false, code: -32600, message: "Invalid request" };
  if (c.params !== undefined && !Array.isArray(c.params)) return { ok: false, code: -32602, message: "params must be an array" };
  const m = c.method;
  if (m === "eth_sendRawTransaction") {
    const p = c.params as unknown[] | undefined;
    if (!p || p.length !== 1 || typeof p[0] !== "string") return { ok: false, code: -32602, message: "eth_sendRawTransaction takes one signed transaction" };
    return { ok: true, kind: "send" };
  }
  if (m in PROTECT_LOCAL) return { ok: true, kind: "local" };
  if (!PROTECT_FORWARD.has(m)) return { ok: false, code: -32601, message: `Method not supported by Morblet Protect: ${m.slice(0, 60)}` };
  if (m === "eth_getLogs") {
    const f = ((c.params as unknown[] | undefined)?.[0] ?? {}) as { fromBlock?: unknown; toBlock?: unknown; blockHash?: unknown };
    if (typeof f.blockHash === "string") return /^0x[0-9a-fA-F]{64}$/.test(f.blockHash) ? { ok: true, kind: "forward" } : { ok: false, code: -32602, message: "Bad blockHash" };
    if (typeof f.fromBlock !== "string" || typeof f.toBlock !== "string" || !BLOCK_HEX.test(f.fromBlock) || !BLOCK_HEX.test(f.toBlock)) {
      return { ok: false, code: -32602, message: "eth_getLogs needs explicit hex fromBlock and toBlock, or a blockHash" };
    }
    const span = BigInt(f.toBlock) - BigInt(f.fromBlock);
    if (span < 0n || span > PROTECT_LOGS_MAX_RANGE) return { ok: false, code: -32602, message: `eth_getLogs range is limited to ${PROTECT_LOGS_MAX_RANGE} blocks` };
  }
  return { ok: true, kind: "forward" };
}
