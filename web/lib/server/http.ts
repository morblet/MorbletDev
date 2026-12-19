import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { isAddress, getAddress } from "viem";
import { chainById } from "@morblet/core";
import { clientIp, sharedCount, sharedStore, takeToken, type Bucket } from "./limit";

export class BadRequest extends Error {}

export function json(data: unknown, init?: { status?: number; maxAge?: number }) {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: {
      "cache-control": init?.maxAge ? `public, s-maxage=${init.maxAge}, stale-while-revalidate=${init.maxAge * 4}` : "no-store",
    },
  });
}

export function fail(e: unknown) {
  if (e instanceof BadRequest) return json({ error: e.message }, { status: 400 });
  if ((e as Error)?.name === "RateLimited") return json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
  console.error(e);
  const msg = (e as Error)?.message ?? "Unknown error";
  return json({ error: msg.length > 300 ? `${msg.slice(0, 300)}...` : msg }, { status: 502 });
}

export function chainParam(req: NextRequest): number {
  const id = Number(req.nextUrl.searchParams.get("chain"));
  if (!chainById(id)) throw new BadRequest("Unsupported chain.");
  return id;
}

export function addressParam(req: NextRequest, name = "address"): `0x${string}` {
  const a = (req.nextUrl.searchParams.get(name) ?? "").trim();
  if (!isAddress(a, { strict: false })) throw new BadRequest("Enter a valid 0x address.");
  return getAddress(a);
}

const buckets = new Map<string, Bucket>();

function limited(): Error {
  const err = new Error("rate limited");
  err.name = "RateLimited";
  return err;
}

/** perMinute requests per client and scope; shared across instances when a Redis REST store is set (see limit.ts). */
export async function rateLimit(req: NextRequest, perMinute: number, scope: string): Promise<void> {
  const key = `${scope}:${clientIp(req.headers)}`;
  const now = Date.now();
  const store = sharedStore();
  if (store) {
    const n = await sharedCount(store, key, now);
    if (n !== null) {
      if (n > perMinute) throw limited();
      return;
    }
  }
  if (!takeToken(buckets, key, perMinute, now)) throw limited();
}
