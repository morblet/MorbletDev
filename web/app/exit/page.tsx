import type { Metadata } from "next";
import { pageMetadata } from "@/lib/pages";
import { Siren } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { ExitTool } from "@/components/tools/ExitTool";

export const metadata: Metadata = pageMetadata("exit");

export default function ExitPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Siren className="size-7 text-danger" aria-hidden />} title="Panic Button" lead="When a wallet stops being yours alone, minutes count. Close every approval, then move tokens and ETH to a new wallet, in that order." />
      <ExitTool />
    </div>
  );
}
