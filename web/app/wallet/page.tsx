import type { Metadata } from "next";
import { pageMetadata } from "@/lib/pages";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { WalletTool } from "@/components/tools/WalletTool";

export const metadata: Metadata = pageMetadata("wallet");

export default function WalletPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<ShieldCheck className="size-7 text-accent" aria-hidden />} title="Wallet Health" lead="An approval you gave last year still lets that contract pull your tokens today. Here is every one, who holds it, and a button to close it." />
      <WalletTool />
    </div>
  );
}
