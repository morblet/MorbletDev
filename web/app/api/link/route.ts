import type { NextRequest } from "next/server";
import { analyzeLink } from "@morblet/core";
import { isBlocked, phishingLists } from "@/lib/server/phishing";
import { BadRequest, fail, json, rateLimit } from "@/lib/server/http";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await rateLimit(req, 60, "link");
    const url = (req.nextUrl.searchParams.get("url") ?? "").slice(0, 2000);
    if (!url.trim()) throw new BadRequest("Paste a link to check.");
    let listChecked = true;
    let lists: Awaited<ReturnType<typeof phishingLists>> | null = null;
    try {
      lists = await phishingLists();
    } catch {
      listChecked = false;
    }
    const report = analyzeLink(url, lists ? (h) => isBlocked(lists!, h) : undefined);
    return json({ ...report, listChecked, listSize: lists?.block.size ?? 0 });
  } catch (e) {
    return fail(e);
  }
}
