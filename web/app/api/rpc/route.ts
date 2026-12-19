import type { NextRequest } from "next/server";
import { chainById } from "@morblet/core";
import { rpcUrlsFor } from "@/lib/server/rpc";
import { json, rateLimit, fail } from "@/lib/server/http";
import { checkRpcBody, type RpcReq } from "@/lib/server/rpcAllow";

export const runtime = "nodejs";

const QUOTA = /(capacity|rate limit|exceeded|too many requests|request limit)/i;

export async function POST(req: NextRequest) {
  try {
    await rateLimit(req, 240, "rpc");
    const chainId = Number(req.nextUrl.searchParams.get("chain"));
    if (!chainById(chainId)) return json({ error: "Unsupported chain" }, { status: 400 });
    const body = (await req.json()) as RpcReq | RpcReq[];
    const check = checkRpcBody(body);
    if (!check.ok) return check.status === 400 ? json({ error: check.error }, { status: 400 }) : json(check.rpcError);
    const payload = JSON.stringify(body);
    let lastErr = "no RPC answered";
    for (const url of rpcUrlsFor(chainId)) {
      try {
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: payload, signal: AbortSignal.timeout(10_000), cache: "no-store" });
        const text = await res.text();
        if (res.status === 429 || res.status >= 500) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        if (res.ok && QUOTA.test(text) && /"error"/.test(text) && /(-32005|429|capacity|limit)/i.test(text)) {
          lastErr = "quota";
          continue;
        }
        return new Response(text, { status: res.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      } catch (e) {
        lastErr = (e as Error).message;
      }
    }
    return json({ jsonrpc: "2.0", id: Array.isArray(body) ? null : body.id, error: { code: -32603, message: `Chain could not be read (${lastErr})` } }, { status: 502 });
  } catch (e) {
    return fail(e);
  }
}
