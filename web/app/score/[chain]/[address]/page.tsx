import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Gauge } from "lucide-react";
import { shortAddress } from "@morblet/core";
import { features, site } from "@/lib/config";
import { shareTarget } from "@/lib/shareParams";
import { PageHeader } from "@/components/ui";
import { ScoreTool } from "@/components/launch/ScoreTool";

type Params = { params: Promise<{ chain: string; address: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const p = await params;
  const t = shareTarget(p.chain, p.address);
  if (!features.score || !t) return {};
  const title = `Security grade for ${shortAddress(t.target)} on ${t.chain.name}`;
  const description = `${site.name} grades wallets from A to F on open approvals, EIP-7702 code and planted look-alikes.`;
  return { title, description, robots: { index: false }, openGraph: { title, description, siteName: site.name }, twitter: { card: "summary_large_image", title, description } };
}

export default async function ScoreShare({ params }: Params) {
  const p = await params;
  const t = shareTarget(p.chain, p.address);
  if (!features.score || !t) notFound();
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Gauge className="size-7 text-accent" aria-hidden />} title="Wallet Security Score" lead={`${shortAddress(t.target)} on ${t.chain.name}, graded straight from the chain.`} />
      <ScoreTool initial={{ chainId: t.chain.id, address: t.target }} />
      <p className="mt-10 text-sm text-muted">
        <Link href="/score" className="font-semibold text-accent hover:text-accent-strong">
          Grade another wallet
        </Link>
      </p>
    </div>
  );
}
