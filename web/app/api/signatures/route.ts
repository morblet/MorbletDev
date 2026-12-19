import type { NextRequest } from "next/server";
import { BadRequest, fail, json, rateLimit } from "@/lib/server/http";

export const runtime = "nodejs";

/** Looks up function names for unknown selectors in Sourcify's public signature database. */
export async function GET(req: NextRequest) {
  try {
    await rateLimit(req, 60, "sig");
    const list = (req.nextUrl.searchParams.get("s") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!list.length || list.length > 20 || !list.every((s) => /^0x[0-9a-f]{8}$/.test(s))) throw new BadRequest("Pass 1 to 20 selectors like 0x095ea7b3.");
    const res = await fetch(`https://api.4byte.sourcify.dev/signature-database/v1/lookup?function=${list.join(",")}&filter=true`, {
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 86400 },
    });
    if (!res.ok) throw new Error(`Signature database answered ${res.status}`);
    const j = (await res.json()) as { result?: { function?: Record<string, { name: string }[] | null> } };
    const out: Record<string, string[]> = {};
    for (const s of list) out[s] = (j.result?.function?.[s] ?? []).map((x) => x.name).slice(0, 5);
    return json({ signatures: out }, { maxAge: 86400 });
  } catch (e) {
    return fail(e);
  }
}
