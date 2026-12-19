import { shortAddress } from "@morblet/core";
import { featureOn } from "@/lib/config";
import { ogImage, OG_SIZE, OG_TYPE } from "@/lib/og";
import { resultImage } from "@/lib/ogResult";
import { getAutopsy } from "@/lib/server/autopsy";
import { shareTarget } from "@/lib/shareParams";

export const runtime = "nodejs";
export const alt = "Drain Autopsy";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** The autopsy result as a share image; the page's plain card when it can't be built. */
export default async function Image({ params }: { params: Promise<{ chain: string; target: string }> }) {
  const p = await params;
  const t = shareTarget(p.chain, p.target, true);
  if (!featureOn("autopsy") || !t) return ogImage("autopsy");
  try {
    const r = await getAutopsy(t.chain.id, t.target);
    if (!r.found) return ogImage("autopsy");
    return resultImage({
      eyebrow: "Drain Autopsy",
      big: r.totalUsd !== null ? `${usd(r.totalUsd)}${r.usdComplete ? "" : "+"}` : undefined,
      bigColor: "danger",
      title: `${shortAddress(r.victim)} on ${t.chain.name}`,
      lines: [r.causeText, r.door ? r.door.title : `${r.losses.length} asset${r.losses.length === 1 ? "" : "s"} lost`],
      footer: `${r.events.filter((e) => e.kind === "drain").length} transfers taken · ${r.collectors.length ? `collector ${shortAddress(r.collectors[0]!.address)}` : "trail followed"}`,
    });
  } catch {
    return ogImage("autopsy");
  }
}
