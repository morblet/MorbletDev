import type { NextRequest } from "next/server";
import { badgeSvg } from "@morblet/core";
import { featureOn } from "@/lib/config";
import { BADGE } from "@/lib/tokens";
import { entryById, readRecord, statusOf } from "@/lib/server/watch";

export const runtime = "nodejs";

/** "Scanned by Morblet" badge for a Skill Watch entry: /badge/<id>.svg. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ file: string }> }) {
  if (!featureOn("watch")) return new Response("Not found", { status: 404 });
  const file = (await ctx.params).file;
  const m = /^([a-z0-9][a-z0-9-]{0,63})\.svg$/.exec(file);
  const entry = m ? entryById(m[1]!) : undefined;
  if (!entry) return new Response("Not found", { status: 404 });
  const status = statusOf(await readRecord(entry.id));
  return new Response(badgeSvg(status.state, BADGE), {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
