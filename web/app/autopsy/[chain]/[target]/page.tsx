import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Microscope } from "lucide-react";
import { features, site } from "@/lib/config";
import { shareTarget } from "@/lib/shareParams";
import { PageHeader } from "@/components/ui";
import { AutopsyTool } from "@/components/launch/AutopsyTool";

type Params = { params: Promise<{ chain: string; target: string }> };

const short = (t: string) => `${t.slice(0, 8)}…${t.slice(-6)}`;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const p = await params;
  const t = shareTarget(p.chain, p.target, true);
  if (!features.autopsy || !t) return {};
  const title = `Drain Autopsy: ${short(t.target)} on ${t.chain.name}`;
  const description = `${site.name} replayed this drain from on-chain data: how the thief got in, each transfer out and where the money went.`;
  return { title, description, robots: { index: false }, openGraph: { title, description, siteName: site.name }, twitter: { card: "summary_large_image", title, description } };
}

export default async function AutopsyShare({ params }: Params) {
  const p = await params;
  const t = shareTarget(p.chain, p.target, true);
  if (!features.autopsy || !t) notFound();
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Microscope className="size-7 text-accent" aria-hidden />} title="Drain Autopsy" lead={`${short(t.target)} on ${t.chain.name}, pieced together from the chain.`} />
      <AutopsyTool initial={{ chainId: t.chain.id, target: t.target }} />
      <p className="mt-10 text-sm text-muted">
        <Link href="/autopsy" className="font-semibold text-accent hover:text-accent-strong">
          Run another autopsy
        </Link>
      </p>
    </div>
  );
}
