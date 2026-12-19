import "server-only";

/**
 * The open eth-phishing-detect list (MIT/ISC licensed, community maintained).
 * About 3.5 MB, so it is kept in memory per server instance and refreshed hourly.
 */
const LIST_URL = "https://raw.githubusercontent.com/MetaMask/eth-phishing-detect/main/src/config.json";
export const PHISHING_LIST_SOURCE = "https://github.com/MetaMask/eth-phishing-detect";
const TTL = 60 * 60 * 1000;

interface Lists {
  block: Set<string>;
  allow: Set<string>;
  loadedAt: number;
  /** The last domains in the published list, newest first. */
  latest: string[];
  /** Newest listed domain with a bait word (claim, airdrop, ...) and no wallet brand: the example the home page checks. */
  sample: string | null;
}

const BAIT = /claim|airdrop|reward|migrat|restore|recover|validat|giveaway/i;
const WALLET_BRANDS = /metamask|rabby|phantom|coinbase|trust|okx/i;

let lists: Lists | null = null;
let loading: Promise<Lists> | null = null;

async function load(): Promise<Lists> {
  const res = await fetch(LIST_URL, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Phishing list answered ${res.status}`);
  const j = (await res.json()) as { blacklist?: string[]; whitelist?: string[] };
  const black = (j.blacklist ?? []).map((d) => d.toLowerCase());
  return { block: new Set(black), allow: new Set((j.whitelist ?? []).map((d) => d.toLowerCase())), loadedAt: Date.now(), latest: black.slice(-8).reverse(), sample: [...black].reverse().find((d) => BAIT.test(d) && !WALLET_BRANDS.test(d)) ?? null };
}

export async function phishingLists(): Promise<Lists> {
  if (lists && Date.now() - lists.loadedAt < TTL) return lists;
  if (!loading) {
    loading = load()
      .then((l) => (lists = l))
      .finally(() => {
        loading = null;
      });
  }
  try {
    return await loading;
  } catch (e) {
    if (lists) return lists; // keep serving the last good copy
    throw e;
  }
}

/** True when the host or any parent domain is on the blocklist and not allowlisted. */
export function isBlocked(l: Lists, host: string): boolean {
  const parts = host.toLowerCase().split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const d = parts.slice(i).join(".");
    if (l.allow.has(d)) return false;
    if (l.block.has(d)) return true;
  }
  return false;
}
