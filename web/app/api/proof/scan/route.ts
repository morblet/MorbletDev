import { fail, json } from "@/lib/server/http";
import { scanGithub } from "@/lib/server/githubScan";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The public repository the home page scans as a worked example. Change it here only. */
const PROOF_REPO = "https://github.com/anthropics/skills";

/**
 * One real scan of a public skills repository, cached at the edge for 6 hours. A failed scan is
 * returned as an error (never cached), so the home page never shows an old or invented result.
 */
export async function GET() {
  try {
    const report = await scanGithub(PROOF_REPO);
    return json({ ...report, url: PROOF_REPO, at: new Date().toISOString(), findings: report.findings.slice(0, 50), findingsCount: report.findings.length }, { maxAge: 21600 });
  } catch (e) {
    return fail(e);
  }
}
