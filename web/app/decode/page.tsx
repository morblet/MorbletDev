import type { Metadata } from "next";
import { pageMetadata } from "@/lib/pages";
import { ScanEye } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { DecodeTool } from "@/components/tools/DecodeTool";

export const metadata: Metadata = pageMetadata("decode");

export default function DecodePage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<ScanEye className="size-7 text-accent" aria-hidden />} title="Sign Translator" lead="Copy the request out of your wallet and drop it here. Approvals, permits, listings, batches and smart-account upgrades come back as sentences." />
      <DecodeTool />
    </div>
  );
}
