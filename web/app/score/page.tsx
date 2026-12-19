import type { Metadata } from "next";
import { Gauge } from "lucide-react";
import { features } from "@/lib/config";
import { LAUNCHES } from "@/lib/launch";
import { pageMetadata } from "@/lib/pages";
import { PageHeader } from "@/components/ui";
import { ComingSoon } from "@/components/launch/ComingSoon";
import { ScorePreview } from "@/components/launch/Previews";
import { ScoreTool } from "@/components/launch/ScoreTool";

export const metadata: Metadata = pageMetadata("score");

const launch = LAUNCHES.find((l) => l.key === "score")!;

export default function ScorePage() {
  if (!features.score) {
    return (
      <ComingSoon
        launch={launch}
        points={["Type any address on Ethereum, Base, Arbitrum, OP or Robinhood Chain; there is nothing to connect.", "Only live risks count: approvals held by plain wallets or unverified contracts, unlimited or year-old approvals, unknown EIP-7702 code and planted look-alikes.", "Each lost point has a link to its fix, and every grade gets a card made for sharing."]}
        preview={<ScorePreview />}
        meanwhile={{ href: "/wallet", label: "Review approvals in Wallet Health" }}
      />
    );
  }
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Gauge className="size-7 text-accent" aria-hidden />} title="Wallet Security Score" lead="A letter from A to F, based on what the wallet has open today. Each lost point tells you how to win it back." />
      <ScoreTool />
    </div>
  );
}
