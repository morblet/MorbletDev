import type { NextRequest } from "next/server";
import { erc20Abi, getAddress, isAddress, isHex } from "viem";
import { chainById, parseSimulation, type SimResult, simulateParams, tokensToLookUp, type TokenInfo } from "@morblet/core";
import { readMany, rpcRequest, RpcAnswerError } from "@/lib/server/rpc";
import { BadRequest, fail, json, rateLimit } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 30;

interface CallBody {
  to?: string | null;
  value?: string;
  data?: string;
}

interface Body extends CallBody {
  chainId?: number | string;
  from?: string;
  /** A batch (wallet_sendCalls): run in order in one block. */
  calls?: CallBody[];
}

function parseValue(v: string | undefined): bigint {
  if (!v) return 0n;
  try {
    const n = BigInt(v);
    if (n < 0n) throw new Error();
    return n;
  } catch {
    throw new BadRequest("Value must be a whole number of wei.");
  }
}

/**
 * Runs a transaction against the current chain state with eth_simulateV1 and returns what would
 * change in the sender's wallet. Read-only: nothing is signed or sent.
 */
export async function POST(req: NextRequest) {
  try {
    await rateLimit(req, 30, "simulate");
    const body = (await req.json().catch(() => null)) as Body | null;
    if (!body) throw new BadRequest("Send the transaction as JSON.");
    const chainId = Number(body.chainId);
    const chain = chainById(chainId);
    if (!chain) throw new BadRequest("Unsupported chain.");
    if (!body.from || !isAddress(body.from, { strict: false })) throw new BadRequest("The sender (from) must be a valid 0x address.");
    const from = getAddress(body.from);
    const list = Array.isArray(body.calls) ? body.calls : [body];
    if (!list.length || list.length > 10) throw new BadRequest("Send between 1 and 10 calls.");
    const txs = list.map((c) => {
      if (c.to && !isAddress(c.to, { strict: false })) throw new BadRequest("The recipient (to) must be a valid 0x address.");
      const data = c.data ?? "0x";
      if (!isHex(data) || data.length > 200_000) throw new BadRequest("Data must be hex.");
      return { from, to: c.to ? getAddress(c.to) : undefined, value: parseValue(c.value), data };
    });

    let sim: SimResult;
    try {
      sim = parseSimulation(await rpcRequest(chainId, "eth_simulateV1", simulateParams(txs)), from);
    } catch (e) {
      // The chain answered: the transaction itself can't run (not enough funds, reverts before the call).
      if (!(e instanceof RpcAnswerError)) throw e;
      sim = { ok: false, revert: e.message.replace(/^execution reverted:?\s*/i, "") || "The transaction reverts.", changes: [], approvals: [] };
    }

    const tokens: Record<string, TokenInfo> = {};
    const addrs = tokensToLookUp(sim).slice(0, 40) as `0x${string}`[];
    if (addrs.length) {
      const reads = await readMany(
        chainId,
        addrs.flatMap((address) => [
          { address, abi: erc20Abi, functionName: "symbol" },
          { address, abi: erc20Abi, functionName: "decimals" },
          { address, abi: erc20Abi, functionName: "name" },
        ]),
      ).catch(() => null);
      addrs.forEach((a, i) => {
        const [symbol, decimals, name] = reads ? reads.slice(i * 3, i * 3 + 3) : [];
        tokens[a.toLowerCase()] = {
          symbol: typeof symbol === "string" ? symbol.slice(0, 24) : undefined,
          decimals: typeof decimals === "number" ? decimals : undefined,
          name: typeof name === "string" ? name.slice(0, 40) : undefined,
        };
      });
    }

    return json({ chainId, from, sim, tokens, nativeSymbol: chain.viem.nativeCurrency.symbol, at: new Date().toISOString() });
  } catch (e) {
    return fail(e);
  }
}
