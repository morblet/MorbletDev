import type { Metadata } from "next";
import { Microscope } from "lucide-react";
import { features } from "@/lib/config";
import { LAUNCHES } from "@/lib/launch";
import { pageMetadata } from "@/lib/pages";
import { PageHeader } from "@/components/ui";
import { ComingSoon } from "@/components/launch/ComingSoon";
import { AutopsyPreview } from "@/components/launch/Previews";
import { AutopsyTool } from "@/components/launch/AutopsyTool";

export const metadata: Metadata = pageMetadata("autopsy");

const launch = LAUNCHES.find((l) => l.key === "autopsy")!;

export default function AutopsyPage() {
  if (!features.autopsy) {
    return (
      <ComingSoon
        launch={launch}
        points={["Start from the emptied wallet or one transaction from the drain, on Ethereum, Base, Arbitrum, OP or Robinhood Chain.", "Picks out the approval, permit or Permit2 signature the thief relied on, explains it through Sign Translator and lines up the transfers out by time.", "Tracks the money to the collecting address, adds up the loss and builds a page and card you can hand to an exchange."]}
        preview={<AutopsyPreview />}
        meanwhile={{ href: "/decode", label: "Decode a request in Sign Translator" }}
      />
    );
  }
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Microscope className="size-7 text-accent" aria-hidden />} title="Drain Autopsy" lead="Start from the emptied wallet or one transaction from the drain. Get the approval that let the thief in, each outgoing transfer and where the money went." />
      <AutopsyTool />
    </div>
  );
}
