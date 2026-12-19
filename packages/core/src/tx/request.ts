import { isAddress } from "viem";
import { verdictOf, type Flag, type Verdict } from "../types";
import { toBigInt } from "../util/format";
import { explain, type Explanation } from "./signature";

/**
 * Explains a raw wallet request (EIP-1193 method + params) as a dapp sends it, so a wallet guard
 * can show it before the wallet opens. Pure: lookups (function names, simulation) happen in the caller.
 */

export interface RequestCall {
  to?: string;
  value?: string;
  data?: string;
}

export interface RequestAnalysis {
  /** Short name of what is being asked. */
  kind: "transaction" | "batch" | "typed-data" | "message" | "blind-hash" | "unknown";
  title: string;
  chainId?: number;
  from?: string;
  explanations: Explanation[];
  /** Present when the request moves funds and can be simulated. */
  simulate?: { from: string; calls: RequestCall[] };
  /** Why a request that moves funds has no simulation. */
  simulateSkipped?: string;
  flags: Flag[];
  verdict: Verdict;
}

/** Same limit as /api/simulate. */
const MAX_SIM_CALLS = 10;

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const isAddr = (v: unknown): v is string => typeof v === "string" && isAddress(v, { strict: false });

function chainOf(v: unknown): number | undefined {
  const n = toBigInt(v);
  return n === null || n <= 0n || n > 1n << 53n ? undefined : Number(n);
}

function weiString(v: unknown): string | undefined {
  const n = toBigInt(v);
  return n === null || n <= 0n ? undefined : n.toString();
}

function finish(a: Omit<RequestAnalysis, "flags" | "verdict">, extra: Flag[] = []): RequestAnalysis {
  const flags = [...extra, ...a.explanations.flatMap((e) => e.flags)];
  return { ...a, flags, verdict: verdictOf(flags) };
}

function hostOf(origin: string): string | undefined {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

export function analyzeWalletRequest(method: string, params: unknown, opts: { walletChainId?: unknown; signatures?: Record<string, string[]>; origin?: string } = {}): RequestAnalysis {
  const p = Array.isArray(params) ? params : [];
  const walletChain = chainOf(opts.walletChainId);
  const ex = (input: string, chainId?: number) => explain(input, { chainId, signatures: opts.signatures });

  switch (method) {
    case "eth_sendTransaction":
    case "eth_signTransaction": {
      const tx = (p[0] ?? {}) as Record<string, unknown>;
      const chainId = chainOf(tx.chainId) ?? walletChain;
      const from = isAddr(tx.from) ? tx.from : undefined;
      const call: RequestCall = { to: isAddr(tx.to) ? tx.to : undefined, value: weiString(tx.value), data: str(tx.data) ?? str(tx.input) };
      const e = ex(JSON.stringify({ ...tx, chainId }), chainId);
      const extra: Flag[] = [];
      if (typeof tx.data === "string" && typeof tx.input === "string" && tx.data.toLowerCase() !== tx.input.toLowerCase()) {
        extra.push({ id: "data-mismatch", severity: "danger", title: "Two different payloads", detail: "The request carries one payload in data and another in input, so the wallet may sign something other than what is shown here." });
      }
      return finish({
        kind: "transaction",
        title: call.to ? "Transaction" : "Contract deployment",
        chainId,
        from,
        explanations: [e],
        simulate: from ? { from, calls: [call] } : undefined,
      }, extra);
    }
    case "wallet_sendCalls": {
      const b = (p[0] ?? {}) as { chainId?: unknown; from?: unknown; calls?: unknown[] };
      const chainId = chainOf(b.chainId) ?? walletChain;
      const from = isAddr(b.from) ? b.from : undefined;
      const calls = (Array.isArray(b.calls) ? b.calls : []).map((c) => {
        const x = (c ?? {}) as Record<string, unknown>;
        return { to: isAddr(x.to) ? x.to : undefined, value: weiString(x.value), data: str(x.data) } satisfies RequestCall;
      });
      const explanations = calls.map((c) => ex(JSON.stringify({ to: c.to, value: c.value ? `0x${BigInt(c.value).toString(16)}` : undefined, data: c.data ?? "0x", chainId }), chainId));
      return finish({
        kind: "batch",
        title: calls.length === 1 ? "Transaction" : `Batch of ${calls.length} calls`,
        chainId,
        from,
        explanations,
        simulate: from && calls.length && calls.length <= MAX_SIM_CALLS ? { from, calls } : undefined,
        simulateSkipped: calls.length > MAX_SIM_CALLS ? `This batch has ${calls.length} calls and Morblet simulates up to ${MAX_SIM_CALLS}. Read every call below.` : undefined,
      });
    }
    case "eth_signTypedData_v4":
    case "eth_signTypedData_v3": {
      const data = p.find((x) => !isAddr(x));
      const from = p.find(isAddr);
      const text = typeof data === "string" ? data : JSON.stringify(data ?? null);
      const e = ex(text, walletChain);
      return finish({ kind: "typed-data", title: "Signature request", chainId: e.chainId ?? walletChain, from, explanations: [e] });
    }
    case "eth_signTypedData": {
      // v1 typed data is an array of { type, name, value }. Rarely used, never readable in a wallet.
      const from = p.find(isAddr);
      const e = ex(JSON.stringify(p.find((x) => Array.isArray(x)) ?? p[0] ?? null), walletChain);
      e.flags.push({ id: "legacy-typed-data", severity: "warning", title: "Old signature format", detail: "This uses the first typed-data version, which few apps still need. Make sure you know why this site asks for it." });
      e.verdict = verdictOf(e.flags);
      return finish({ kind: "typed-data", title: "Signature request (old format)", chainId: walletChain, from, explanations: [e] });
    }
    case "personal_sign": {
      // personal_sign is [message, address], but some apps swap them.
      const message = isAddr(p[0]) && !isAddr(p[1]) ? p[1] : p[0];
      const from = p.find((x) => x !== message && isAddr(x));
      const e = ex(String(message ?? ""), walletChain);
      const text = e.fields.find((f) => f.label === "message")?.value ?? "";
      const siwe = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^\s/]+) wants you to sign in with your Ethereum account/i.exec(text);
      const host = opts.origin ? hostOf(opts.origin) : undefined;
      if (siwe && host && siwe[1]!.toLowerCase().replace(/:\d+$/, "") !== host) {
        e.flags.push({
          id: "siwe-other-site",
          severity: "danger",
          title: "Sign-in for a different site",
          detail: `This page (${host}) asks you to sign in to ${siwe[1]}. A real site only asks you to sign in to itself; a copy uses your signature to log in as you elsewhere.`,
        });
        e.verdict = verdictOf(e.flags);
      }
      return finish({ kind: "message", title: "Message signature", chainId: walletChain, from, explanations: [e] });
    }
    case "eth_sign": {
      const from = isAddr(p[0]) ? p[0] : undefined;
      const e = ex(String(p[1] ?? ""), walletChain);
      if (!e.flags.some((f) => f.severity === "danger")) {
        e.flags.push({ id: "eth-sign", severity: "danger", title: "Signs raw data with eth_sign", detail: "eth_sign can sign a transaction or permit you can't read. Most wallets turned it off; legitimate apps don't need it." });
        e.verdict = verdictOf(e.flags);
      }
      return finish({ kind: "blind-hash", title: "Blind signature", chainId: walletChain, from, explanations: [e] });
    }
    default:
      return finish({ kind: "unknown", title: method, chainId: walletChain, explanations: [] });
  }
}
