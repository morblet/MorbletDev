import type { NextRequest } from "next/server";
import { chainById } from "@morblet/core";
import { offResponse } from "@/lib/server/feature";
import { BadRequest, fail, json, rateLimit } from "@/lib/server/http";
import { inspectRawTx } from "@/lib/server/protect";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Runs the Protect checks on a signed transaction and returns the verdict. Never broadcasts. */
export async function POST(req: NextRequest) {
  const off = offResponse("protect");
  if (off) return off;
  try {
    await rateLimit(req, 20, "protect-check");
    const body = (await req.json().catch(() => null)) as { chainId?: unknown; raw?: unknown } | null;
    if (!body) throw new BadRequest("Send { chainId, raw } as JSON.");
    const chainId = Number(body.chainId);
    if (!chainById(chainId)) throw new BadRequest("Unsupported chain.");
    const { facts, verdict } = await inspectRawTx(chainId, body.raw);
    return json({ chainId, hash: facts.hash, from: facts.from, to: facts.to, value: facts.value.toString(), nonce: facts.nonce, type: facts.type, verdict });
  } catch (e) {
    return fail(e);
  }
}
