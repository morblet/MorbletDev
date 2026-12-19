import { isAddress } from "viem";
import type { SimResult, TokenInfo } from "@morblet/core";
import { api } from "./api";

export interface SimTxInput {
  chainId: number;
  from: string;
  to?: string;
  value?: string;
  data?: string;
}

export interface SimResponse {
  chainId: number;
  from: string;
  sim: SimResult;
  tokens: Record<string, TokenInfo>;
  nativeSymbol: string;
  at: string;
}

const addr = (v: unknown) => (typeof v === "string" && isAddress(v.trim(), { strict: false }) ? v.trim() : undefined);

function wei(v: unknown): string | undefined {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  try {
    const n = BigInt(v);
    return n > 0n ? n.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** The transaction fields in what was pasted: a JSON transaction (or eth_sendTransaction params) or bare calldata. */
export function txFromInput(raw: string, fallback: { to?: string; from?: string }): { from?: string; to?: string; value?: string; data?: string } {
  const text = raw.trim();
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      let json = JSON.parse(text) as unknown;
      if (Array.isArray(json)) json = json.find((x) => x && typeof x === "object");
      const o = (json ?? {}) as Record<string, unknown>;
      const data = typeof o.data === "string" ? o.data : typeof o.input === "string" ? o.input : undefined;
      return { from: addr(o.from) ?? addr(fallback.from), to: addr(o.to) ?? addr(fallback.to), value: wei(o.value), data };
    } catch {
      return {};
    }
  }
  return { from: addr(fallback.from), to: addr(fallback.to), data: text };
}

export function simulateTx(tx: SimTxInput): Promise<SimResponse> {
  return api<SimResponse>("/api/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(tx) }, 1);
}
