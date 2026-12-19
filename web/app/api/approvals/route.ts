import type { NextRequest } from "next/server";
import { scoreHealth } from "@morblet/core";
import { getApprovals } from "@/lib/server/approvals";
import { getPoisonReport } from "@/lib/server/history";
import { addressParam, chainParam, fail, json, rateLimit } from "@/lib/server/http";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    await rateLimit(req, 20, "approvals");
    const chainId = chainParam(req);
    const address = addressParam(req);
    const [poison, base] = await Promise.all([getPoisonReport(chainId, address).catch(() => null), getApprovals(chainId, address)]);
    const r = { ...base, health: scoreHealth({ approvals: base.approvals, delegate: base.delegate, lookalikes: poison?.lookalikes.length ?? 0 }) };
    return json(
      {
        ...r,
        lookalikes: poison ? poison.lookalikes.length : null,
        approvals: r.approvals.map((a) => ({ ...a, allowance: a.allowance.toString() })),
      },
      { maxAge: 0 },
    );
  } catch (e) {
    return fail(e);
  }
}
