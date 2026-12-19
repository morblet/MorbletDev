import type { NextRequest } from "next/server";
import { getAutopsy, targetKind } from "@/lib/server/autopsy";
import { offResponse } from "@/lib/server/feature";
import { BadRequest, chainParam, fail, json, rateLimit } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Drain Autopsy for a wallet address or a transaction hash. Read-only. */
export async function GET(req: NextRequest) {
  const off = offResponse("autopsy");
  if (off) return off;
  try {
    await rateLimit(req, 10, "autopsy");
    const chainId = chainParam(req);
    const target = (req.nextUrl.searchParams.get("target") ?? "").trim();
    if (!targetKind(target)) throw new BadRequest("Paste a wallet address (0x + 40 characters) or a transaction hash (0x + 64 characters).");
    return json(await getAutopsy(chainId, target));
  } catch (e) {
    return fail(e);
  }
}
