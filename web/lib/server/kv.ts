import "server-only";
import { sharedStore, type SharedStore } from "./limit";

/**
 * Small JSON store on the same Redis REST service the rate limit uses (Upstash, or Vercel's
 * marketplace Redis). Without one, get returns null and set does nothing: callers must work without it.
 */

async function command(store: SharedStore, cmd: unknown[]): Promise<unknown> {
  const res = await fetch(store.url, {
    method: "POST",
    headers: { authorization: `Bearer ${store.token}`, "content-type": "application/json" },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(2500),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Store answered ${res.status}`);
  return ((await res.json()) as { result?: unknown }).result;
}

export function kvAvailable(): boolean {
  return sharedStore() !== null;
}

export async function kvGet<T>(key: string): Promise<T | null> {
  const store = sharedStore();
  if (!store) return null;
  try {
    const v = await command(store, ["GET", key]);
    return typeof v === "string" ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

export async function kvSet(key: string, value: unknown): Promise<boolean> {
  const store = sharedStore();
  if (!store) return false;
  try {
    await command(store, ["SET", key, JSON.stringify(value)]);
    return true;
  } catch {
    return false;
  }
}
