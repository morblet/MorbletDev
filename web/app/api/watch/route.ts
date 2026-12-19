import { offResponse } from "@/lib/server/feature";
import { fail, json } from "@/lib/server/http";
import { listStatuses } from "@/lib/server/watch";

export const runtime = "nodejs";

/** Every Skill Watch entry with its latest scan. Reads stored results only; never scans. */
export async function GET() {
  const off = offResponse("watch");
  if (off) return off;
  try {
    return json({ entries: await listStatuses(), at: new Date().toISOString() }, { maxAge: 300 });
  } catch (e) {
    return fail(e);
  }
}
