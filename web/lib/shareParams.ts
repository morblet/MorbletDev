import { getAddress, isAddress } from "viem";
import { chainByKey, type ChainInfo } from "@morblet/core";

/** /<tool>/<chain-key>/<address or hash> share URLs. Null for anything else. */
export function shareTarget(chainKey: string, target: string, allowHash = false): { chain: ChainInfo; target: string } | null {
  const chain = chainByKey(chainKey);
  if (!chain) return null;
  const t = decodeURIComponent(target).trim();
  if (isAddress(t, { strict: false })) return { chain, target: getAddress(t) };
  if (allowHash && /^0x[0-9a-fA-F]{64}$/.test(t)) return { chain, target: t.toLowerCase() };
  return null;
}
