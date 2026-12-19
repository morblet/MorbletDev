import type { NextRequest } from "next/server";
import { offResponse } from "@/lib/server/feature";
import { fail, json, rateLimit } from "@/lib/server/http";
import { entryById, isStale, readRecord, scanEntry, statusOf } from "@/lib/server/watch";

export const runtime = "nodejs";
export const maxDuration = 60;

/** One Skill Watch entry. Rescans when the newest result is more than a day old. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const off = offResponse("watch");
  if (off) return off;
  try {
    const entry = entryById((await ctx.params).id);
    if (!entry) return json({ error: "Not on the Skill Watch list." }, { status: 404 });
    let record = await readRecord(entry.id);
    if (isStale(record)) {
      await rateLimit(req, 6, "watch-scan");
      record = await scanEntry(entry);
    }
    const status = statusOf(record);
    return json({ ...entry, status, error: record.error ?? null }, record.error ? undefined : { maxAge: 900 });
  } catch (e) {
    return fail(e);
  }
}
