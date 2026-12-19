import "server-only";

/**
 * Reported scam addresses from the open ScamSniffer database (github.com/scamsniffer/scam-database,
 * blacklist/address.json). Kept in memory per server instance and refreshed hourly, like the phishing list.
 */
const LIST_URL = "https://raw.githubusercontent.com/scamsniffer/scam-database/main/blacklist/address.json";
export const SCAM_LIST_SOURCE = "https://github.com/scamsniffer/scam-database";
const TTL = 60 * 60 * 1000;

interface ScamList {
  set: Set<string>;
  loadedAt: number;
}

let list: ScamList | null = null;
let loading: Promise<ScamList> | null = null;

async function load(): Promise<ScamList> {
  const res = await fetch(LIST_URL, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Scam address list answered ${res.status}`);
  const j = (await res.json()) as unknown;
  if (!Array.isArray(j)) throw new Error("Scam address list has an unexpected shape");
  const set = new Set(j.filter((a): a is string => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a)).map((a) => a.toLowerCase()));
  if (!set.size) throw new Error("Scam address list is empty");
  return { set, loadedAt: Date.now() };
}

/** The list, or null when it can't be loaded and no earlier copy exists. */
export async function scamList(): Promise<ScamList | null> {
  if (list && Date.now() - list.loadedAt < TTL) return list;
  if (!loading) {
    loading = load()
      .then((l) => (list = l))
      .finally(() => {
        loading = null;
      });
  }
  try {
    return await loading;
  } catch (e) {
    console.error(e);
    return list;
  }
}
