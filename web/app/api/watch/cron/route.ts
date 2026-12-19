import type { NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { offResponse } from "@/lib/server/feature";
import { kvAvailable } from "@/lib/server/kv";
import { json } from "@/lib/server/http";
import { readRecord, scanEntry, WATCH_LIST } from "@/lib/server/watch";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Entries scanned per run, oldest first. With 14 entries and a daily run, each is rescanned within a week. */
const BATCH = 3;
const BUDGET_MS = 45_000;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Daily rescan (Vercel Cron, web/vercel.json). Needs CRON_SECRET (Vercel sends it as a bearer token)
 * and a Redis REST store to keep results. Scans a few public repositories per run, one at a time.
 */
export async function GET(req: NextRequest) {
  const off = offResponse("watch");
  if (off) return off;
  if (!authorized(req)) return json({ error: "Unauthorized" }, { status: 401 });
  if (!kvAvailable()) return json({ error: "No store configured: set a Redis REST store so scans are kept." }, { status: 503 });
  const started = Date.now();
  const records = await Promise.all(WATCH_LIST.map(async (e) => ({ e, r: await readRecord(e.id) })));
  const queue = records.sort((a, b) => Date.parse(a.r.current?.at ?? "1970-01-01") - Date.parse(b.r.current?.at ?? "1970-01-01")).slice(0, BATCH);
  const done: { id: string; ok: boolean }[] = [];
  for (const { e } of queue) {
    if (Date.now() - started > BUDGET_MS) break;
    const r = await scanEntry(e);
    done.push({ id: e.id, ok: !r.error });
  }
  return json({ scanned: done });
}
