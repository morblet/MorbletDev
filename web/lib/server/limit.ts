/**
 * Rate limiting for the public read-only API.
 *
 * Shared across server instances when a Redis REST store is configured (Upstash, or Vercel's
 * marketplace Redis which sets KV_REST_API_URL / KV_REST_API_TOKEN). Without one, or when the store
 * does not answer within 800 ms, each instance keeps its own token bucket, which still stops one
 * client hammering a single instance. A store failure never blocks a request.
 */

export interface Bucket {
  tokens: number;
  at: number;
}

/** Token bucket: refills perMinute tokens per minute, holds at most perMinute. Returns false when empty. */
export function takeToken(buckets: Map<string, Bucket>, key: string, perMinute: number, now: number): boolean {
  const b = buckets.get(key) ?? { tokens: perMinute, at: now };
  b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60_000) * perMinute);
  b.at = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    return false;
  }
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 5000) buckets.delete(buckets.keys().next().value!);
  return true;
}

/** The client address as Vercel reports it (first x-forwarded-for entry). */
export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "local";
}

export interface SharedStore {
  url: string;
  token: string;
}

export function sharedStore(env: Record<string, string | undefined> = process.env): SharedStore | null {
  const url = (env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || "").trim().replace(/\/$/, "");
  const token = (env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || "").trim();
  return url.startsWith("https://") && token ? { url, token } : null;
}

/**
 * Counts one request in a fixed one-minute window shared by all instances.
 * Returns the count in this window, or null when the store is not set or does not answer.
 */
export async function sharedCount(store: SharedStore, key: string, now: number, fetchFn: typeof fetch = fetch): Promise<number | null> {
  const k = `rl:${key}:${Math.floor(now / 60_000)}`;
  try {
    const res = await fetchFn(`${store.url}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${store.token}`, "content-type": "application/json" },
      body: JSON.stringify([
        ["INCR", k],
        ["EXPIRE", k, "120"],
      ]),
      signal: AbortSignal.timeout(800),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const out = (await res.json()) as { result?: unknown }[];
    const n = Number(out?.[0]?.result);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}
