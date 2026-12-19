import type { Metadata } from "next";
import { pageMetadata } from "@/lib/pages";
import { Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { PoisonTool } from "@/components/tools/PoisonTool";

export const metadata: Metadata = pageMetadata("address");

export default function AddressPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Wallet className="size-7 text-accent" aria-hidden />} title="Poison Guard" lead="A poisoner drops dust into your history from an address that begins and ends like a real contact, betting you will copy it next time." />
      <PoisonTool />
    </div>
  );
}
