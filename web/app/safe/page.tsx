import type { Metadata } from "next";
import { pageMetadata } from "@/lib/pages";
import { Users } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { SafeTool } from "@/components/tools/SafeTool";

export const metadata: Metadata = pageMetadata("safe");

export default function SafePage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Users className="size-7 text-accent" aria-hidden />} title="Safe Verifier" lead="Rebuild the Safe hash on your device and hold it up against your hardware wallet screen. Delegatecalls and owner swaps get a warning." />
      <SafeTool />
    </div>
  );
}
