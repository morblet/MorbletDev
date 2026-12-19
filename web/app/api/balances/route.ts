import type { NextRequest } from "next/server";
import { erc20Abi } from "viem";
import { listTokenTransfers } from "@/lib/server/explorer";
import { publicClient, readMany } from "@/lib/server/rpc";
import { addressParam, chainParam, fail, json, rateLimit } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Native balance plus ERC-20 balances of every token seen in the wallet's transfer history. */
export async function GET(req: NextRequest) {
  try {
    await rateLimit(req, 20, "balances");
    const chainId = chainParam(req);
    const address = addressParam(req);
    const [native, transfers] = await Promise.all([publicClient(chainId).getBalance({ address }), listTokenTransfers(chainId, address, 1000)]);
    const tokens = [...new Set(transfers.items.filter((t) => !t.tokenType || t.tokenType === "ERC-20").map((t) => t.token.toLowerCase()))].filter((t) => /^0x[0-9a-f]{40}$/.test(t)).slice(0, 300);
    const reads = await readMany(
      chainId,
      tokens.flatMap((t) => [
        { address: t as `0x${string}`, abi: erc20Abi, functionName: "balanceOf", args: [address] },
        { address: t as `0x${string}`, abi: erc20Abi, functionName: "symbol" },
        { address: t as `0x${string}`, abi: erc20Abi, functionName: "decimals" },
      ]),
    );
    const unreadable = tokens.filter((_, i) => reads[i * 3] === undefined).length;
    if (tokens.length && unreadable === tokens.length) throw new Error("Couldn't read token balances from the chain right now. Try again in a minute.");
    const balances = tokens
      .map((t, i) => ({ token: t, balance: reads[i * 3] as bigint | undefined, symbol: reads[i * 3 + 1] as string | undefined, decimals: reads[i * 3 + 2] as number | undefined }))
      .filter((b) => typeof b.balance === "bigint" && b.balance > 0n && typeof b.decimals === "number")
      .map((b) => ({ ...b, balance: b.balance!.toString() }));
    return json({ chainId, address, native: native.toString(), tokens: balances, transfersChecked: transfers.items.length, unreadable, complete: transfers.complete, source: transfers.source });
  } catch (e) {
    return fail(e);
  }
}
