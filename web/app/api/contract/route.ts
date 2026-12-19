import type { NextRequest } from "next/server";
import { erc20Abi, parseAbi } from "viem";
import { delegateFromCode, knownContract } from "@morblet/core";
import { addressMeta } from "@/lib/server/explorer";
import { publicClient, readMany } from "@/lib/server/rpc";
import { addressParam, chainParam, fail, json, rateLimit } from "@/lib/server/http";

export const runtime = "nodejs";

const SAFE_ABI = parseAbi([
  "function VERSION() view returns (string)",
  "function nonce() view returns (uint256)",
  "function getThreshold() view returns (uint256)",
  "function getOwners() view returns (address[])",
]);

/** What an address is: wallet or contract, token details, Safe details, explorer label. */
export async function GET(req: NextRequest) {
  try {
    await rateLimit(req, 60, "contract");
    const chainId = chainParam(req);
    const address = addressParam(req);
    const code = await publicClient(chainId).getCode({ address });
    const delegate = delegateFromCode(code ?? null);
    const isContract = !!code && code !== "0x" && !delegate;
    if (!isContract) return json({ chainId, address, isContract: false, delegate });
    const [symbol, decimals, name, version, nonce, threshold, owners] = await readMany(chainId, [
      { address, abi: erc20Abi, functionName: "symbol" },
      { address, abi: erc20Abi, functionName: "decimals" },
      { address, abi: erc20Abi, functionName: "name" },
      { address, abi: SAFE_ABI, functionName: "VERSION" },
      { address, abi: SAFE_ABI, functionName: "nonce" },
      { address, abi: SAFE_ABI, functionName: "getThreshold" },
      { address, abi: SAFE_ABI, functionName: "getOwners" },
    ]);
    const meta = await addressMeta(chainId, address);
    const safe = typeof version === "string" && typeof nonce === "bigint" ? { version, nonce: nonce.toString(), threshold: String(threshold ?? ""), owners: (owners as string[] | undefined) ?? [] } : null;
    return json({
      chainId,
      address,
      isContract: true,
      label: knownContract(address, chainId)?.label ?? meta?.name,
      verified: meta?.isVerified ?? null,
      token: typeof symbol === "string" ? { symbol, decimals: typeof decimals === "number" ? decimals : undefined, name } : null,
      safe,
    });
  } catch (e) {
    return fail(e);
  }
}
