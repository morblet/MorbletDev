/**
 * The read-only JSON-RPC allowlist behind /api/rpc. The browser reads chains only through this route;
 * anything that signs, sends or changes node state is refused here, so writes always go through the wallet.
 */
export const RPC_ALLOWED: ReadonlySet<string> = new Set([
  "eth_chainId",
  "eth_blockNumber",
  "eth_call",
  "eth_estimateGas",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
  "eth_getBalance",
  "eth_getCode",
  "eth_getTransactionCount",
  "eth_getTransactionByHash",
  "eth_getTransactionReceipt",
  "eth_getBlockByNumber",
  "net_version",
]);

export const RPC_MAX_BATCH = 50;

export type RpcReq = { jsonrpc: "2.0"; id: unknown; method: string; params?: unknown[] };

export type RpcCheck =
  | { ok: true; list: RpcReq[] }
  | { ok: false; status: 400; error: string }
  | { ok: false; status: 200; rpcError: { jsonrpc: "2.0"; id: unknown; error: { code: number; message: string } } };

/** Checks a request body (single call or batch) against the allowlist before anything is forwarded. */
export function checkRpcBody(body: unknown): RpcCheck {
  const list = (Array.isArray(body) ? body : [body]) as RpcReq[];
  if (list.length === 0) return { ok: false, status: 400, error: "Empty batch" };
  if (list.length > RPC_MAX_BATCH) return { ok: false, status: 400, error: "Batch too large" };
  for (const r of list) {
    if (!r || typeof r !== "object" || typeof r.method !== "string" || !RPC_ALLOWED.has(r.method)) {
      const id = r && typeof r === "object" ? (r.id ?? null) : null;
      return { ok: false, status: 200, rpcError: { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not allowed: ${String(r && typeof r === "object" ? r.method : r)}` } } };
    }
  }
  return { ok: true, list };
}
