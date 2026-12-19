import type { NextRequest } from "next/server";
import { fail, json, rateLimit } from "@/lib/server/http";
import { scanGithub } from "@/lib/server/githubScan";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    await rateLimit(req, 10, "scan");
    const { url } = (await req.json().catch(() => ({}))) as { url?: string };
    return json(await scanGithub(String(url ?? "")));
  } catch (e) {
    return fail(e);
  }
}
