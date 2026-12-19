import type { Metadata } from "next";
import Link from "next/link";
import { Radar } from "lucide-react";
import { features, site } from "@/lib/config";
import { LAUNCHES } from "@/lib/launch";
import { pageMetadata } from "@/lib/pages";
import { PageHeader } from "@/components/ui";
import { ComingSoon } from "@/components/launch/ComingSoon";
import { WatchPreview } from "@/components/launch/Previews";
import { WatchList } from "@/components/launch/WatchList";

export const metadata: Metadata = pageMetadata("watch");

const launch = LAUNCHES.find((l) => l.key === "watch")!;

export default function WatchPage() {
  if (!features.watch) {
    return (
      <ComingSoon
        launch={launch}
        points={["An open list of well-known MCP servers and agent skills, read by the same Skill Scan engine anyone can run.", "Each repository goes back through the scanner on a timer and shows its newest result with a date.", "Maintainers get a “Scanned by Morblet” README badge that flips once a result slips."]}
        preview={<WatchPreview />}
        meanwhile={{ href: "/scan", label: "Run Skill Scan on a repo now" }}
      />
    );
  }
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Radar className="size-7 text-accent" aria-hidden />} title="Skill Watch" lead="Well-known MCP servers and agent skills, put through Skill Scan again and again. Their badge goes red as soon as a result slips." />
      <WatchList siteUrl={site.url} />
      <p className="mt-6 text-sm text-muted">
        Findings are what the scanner flags, for a person to read; a finding in documentation or tests is often harmless. Scan any repo yourself with{" "}
        <Link href="/scan" className="font-semibold text-accent hover:text-accent-strong">
          Skill Scan
        </Link>
        .
      </p>
    </div>
  );
}
