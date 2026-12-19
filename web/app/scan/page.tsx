import type { Metadata } from "next";
import { pageMetadata } from "@/lib/pages";
import { FileSearch } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { ScanTool } from "@/components/tools/ScanTool";
import { CliInstall } from "@/components/CliInstall";

export const metadata: Metadata = pageMetadata("scan");

export default function ScanPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<FileSearch className="size-7 text-accent" aria-hidden />} title="Skill Scan" lead="Give it a skill, an MCP server or a repo your agent wants to install. A local folder or pasted text is read inside this tab and stays on your device." />
      <ScanTool terminal={<CliInstall example="scan ./my-skill" note="Danger means exit code 2, handy as a CI gate." />} />
    </div>
  );
}
