import type { NextRequest } from "next/server";
import { offResponse } from "@/lib/server/feature";
import { addressParam, chainParam, fail, json, rateLimit } from "@/lib/server/http";
import { getScore } from "@/lib/server/score";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Wallet Security Score (A to F) for any address. Read-only. */
export async function GET(req: NextRequest) {
  const off = offResponse("score");
  if (off) return off;
  try {
    await rateLimit(req, 20, "score");
    return json(await getScore(chainParam(req), addressParam(req)));
  } catch (e) {
    return fail(e);
  }
}
