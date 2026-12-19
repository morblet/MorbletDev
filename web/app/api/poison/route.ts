import type { NextRequest } from "next/server";
import { getPoisonReport } from "@/lib/server/history";
import { addressParam, chainParam, fail, json, rateLimit } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    await rateLimit(req, 20, "poison");
    return json(await getPoisonReport(chainParam(req), addressParam(req)));
  } catch (e) {
    return fail(e);
  }
}
