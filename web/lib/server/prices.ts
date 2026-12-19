import "server-only";

/**
 * Current USD prices from DefiLlama's open coins API (coins.llama.fi, no key). A token without a price
 * is left out; callers show "price unavailable" rather than a guess.
 */
const LLAMA_CHAIN: Record<number, string> = { 1: "ethereum", 8453: "base", 42161: "arbitrum", 10: "optimism" };

export async function usdPrices(chainId: number, tokens: string[], withNative: boolean): Promise<Record<string, number>> {
  const chain = LLAMA_CHAIN[chainId];
  const ids: string[] = [];
  if (withNative) ids.push("coingecko:ethereum");
  if (chain) for (const t of tokens.slice(0, 60)) if (/^0x[0-9a-fA-F]{40}$/.test(t)) ids.push(`${chain}:${t.toLowerCase()}`);
  if (!ids.length) return {};
  try {
    const res = await fetch(`https://coins.llama.fi/prices/current/${ids.join(",")}`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (!res.ok) return {};
    const j = (await res.json()) as { coins?: Record<string, { price?: number; confidence?: number }> };
    const out: Record<string, number> = {};
    for (const [id, v] of Object.entries(j.coins ?? {})) {
      if (typeof v.price !== "number" || !Number.isFinite(v.price) || (v.confidence !== undefined && v.confidence < 0.8)) continue;
      const key = id === "coingecko:ethereum" ? "native" : id.split(":")[1]!.toLowerCase();
      out[key] = v.price;
    }
    return out;
  } catch {
    return {};
  }
}
