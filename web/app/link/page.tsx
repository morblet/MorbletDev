import type { Metadata } from "next";
import { pageMetadata } from "@/lib/pages";
import { Link2 } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { LinkTool } from "@/components/tools/LinkTool";

export const metadata: Metadata = pageMetadata("link");

export default function LinkPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Link2 className="size-7 text-accent" aria-hidden />} title="Link Check" lead="Fake claim pages and fake support desks borrow real names and swap a letter. Run the URL here while your wallet is still disconnected." />
      <LinkTool />
    </div>
  );
}
