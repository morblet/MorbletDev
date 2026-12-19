/** Client fetch with retries on network errors and 5xx. Never returns stale or invented data. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(url: string, init?: RequestInit, retries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { ...init, cache: "no-store" });
      const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
      if (!res.ok) {
        const err = new ApiError(body?.error ?? `Request failed (${res.status})`, res.status);
        if (res.status < 500) throw err;
        last = err;
      } else if (!body) {
        last = new ApiError("Empty response", res.status);
      } else {
        return body;
      }
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) throw e;
      last = e;
    }
    if (i < retries) await new Promise((r) => setTimeout(r, 600 * (i + 1)));
  }
  throw last instanceof Error ? last : new Error("Request failed");
}

export function errorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/failed to fetch|networkerror|load failed/i.test(m)) return "Morblet is out of reach. Check your connection, then retry.";
  return m;
}
