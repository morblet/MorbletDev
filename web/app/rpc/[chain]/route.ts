import type { NextRequest } from "next/server";
import { chainById, chainByKey, PROTECT_REJECT_CODE, rejectMessage } from "@morblet/core";
import { featureOn, site } from "@/lib/config";
import { BadRequest, rateLimit } from "@/lib/server/http";
import { inspectRawTx } from "@/lib/server/protect";
import { checkProtectCall, PROTECT_LOCAL, PROTECT_MAX_BATCH, type ProtectCall } from "@/lib/server/protectRpc";
import { rpcRequest, RpcAnswerError } from "@/lib/server/rpc";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Morblet Protect: a JSON-RPC endpoint any wallet can use as its network RPC.
 * Reads go to the chain's RPCs; every eth_sendRawTransaction is checked first and refused, with the
 * reason in the error message, when it is dangerous. Off (404) until NEXT_PUBLIC_FEATURE_PROTECT_RPC=1.
 */

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS } });
}

function chainFrom(param: string): number | null {
  const byKey = chainByKey(param.toLowerCase());
  if (byKey) return byKey.id;
  const id = Number(param);
  return Number.isInteger(id) && chainById(id) ? id : null;
}

const err = (id: unknown, code: number, message: string, data?: unknown) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data !== undefined && { data }) } });

async function handle(req: NextRequest, chainId: number, c: ProtectCall): Promise<unknown> {
  const check = checkProtectCall(c);
  const id = c && typeof c === "object" ? (c.id ?? null) : null;
  if (!check.ok) return err(id, check.code, check.message);
  const method = c.method as string;
  const params = (c.params as unknown[] | undefined) ?? [];
  if (check.kind === "local") return { jsonrpc: "2.0", id, result: PROTECT_LOCAL[method] };
  try {
    if (check.kind === "send") {
      await rateLimit(req, 30, "protect-send");
      const { facts, verdict } = await inspectRawTx(chainId, params[0]);
      if (verdict.decision === "block") return err(id, PROTECT_REJECT_CODE, rejectMessage(verdict, site.url), { reasons: verdict.reasons, hash: facts.hash });
    }
    return { jsonrpc: "2.0", id, result: await rpcRequest(chainId, method, params) };
  } catch (e) {
    if (e instanceof RpcAnswerError) return err(id, e.code ?? -32000, e.message);
    if (e instanceof BadRequest) return err(id, -32602, e.message);
    if ((e as Error)?.name === "RateLimited") return err(id, -32005, "Too many transactions from this address. Try again in a minute.");
    console.error(e);
    return err(id, -32603, "The chain could not be reached. Try again.");
  }
}

export async function OPTIONS() {
  if (!featureOn("protect")) return new Response(null, { status: 404 });
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET() {
  if (!featureOn("protect")) return reply({ error: "Not found" }, 404);
  return reply({ error: "This is the Morblet Protect JSON-RPC endpoint. Set it as the RPC URL of a network in your wallet; details at /protect." }, 405);
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ chain: string }> }) {
  if (!featureOn("protect")) return reply({ error: "Not found" }, 404);
  const chainId = chainFrom((await ctx.params).chain);
  if (!chainId) return reply({ error: "Unsupported chain" }, 404);
  try {
    await rateLimit(req, 600, "protect-rpc");
  } catch {
    return reply(err(null, -32005, "Too many requests. Try again in a minute."), 429);
  }
  const text = await req.text();
  if (text.length > 512_000) return reply(err(null, -32600, "Request too large"), 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(err(null, -32700, "Parse error"));
  }
  if (Array.isArray(body)) {
    if (!body.length || body.length > PROTECT_MAX_BATCH) return reply(err(null, -32600, `Batches take 1 to ${PROTECT_MAX_BATCH} calls`));
    return reply(await Promise.all(body.map((c) => handle(req, chainId, c as ProtectCall))));
  }
  return reply(await handle(req, chainId, body as ProtectCall));
}
