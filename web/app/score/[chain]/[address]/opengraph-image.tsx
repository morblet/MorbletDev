import { shortAddress } from "@morblet/core";
import { featureOn } from "@/lib/config";
import { ogImage, OG_SIZE, OG_TYPE } from "@/lib/og";
import { resultImage } from "@/lib/ogResult";
import { getScore } from "@/lib/server/score";
import { shareTarget } from "@/lib/shareParams";

export const runtime = "nodejs";
export const alt = "Wallet Security Score";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** The live grade as a share image. If the chain can't be read, the page's plain card is used instead. */
export default async function Image({ params }: { params: Promise<{ chain: string; address: string }> }) {
  const p = await params;
  const t = shareTarget(p.chain, p.address);
  if (!featureOn("score") || !t) return ogImage("score");
  try {
    const s = await getScore(t.chain.id, t.target);
    const top = s.items.filter((i) => i.severity !== "info").slice(0, 2).map((i) => i.title);
    return resultImage({
      eyebrow: "Security grade",
      big: s.grade,
      bigColor: s.grade === "A" || s.grade === "B" ? "clear" : s.grade === "F" ? "danger" : "warning",
      title: `${shortAddress(s.address)} on ${t.chain.name}`,
      lines: top.length ? top : ["No open risks found."],
      footer: `${s.points}/100 · ${s.counts.approvals} open approvals${s.partial ? " · partial data" : ""}`,
    });
  } catch {
    return ogImage("score");
  }
}
