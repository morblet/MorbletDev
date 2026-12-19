import { fail, json } from "@/lib/server/http";
import { phishingLists, PHISHING_LIST_SOURCE } from "@/lib/server/phishing";

export const runtime = "nodejs";

/** State of the phishing list the link checks use: size, when this server loaded it, and a few listed domains. */
export async function GET() {
  try {
    const l = await phishingLists();
    return json(
      { source: PHISHING_LIST_SOURCE, size: l.block.size, allowSize: l.allow.size, loadedAt: new Date(l.loadedAt).toISOString(), latest: l.latest, sample: l.sample },
      { maxAge: 300 },
    );
  } catch (e) {
    return fail(e);
  }
}
