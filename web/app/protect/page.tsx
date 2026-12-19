import type { Metadata } from "next";
import { ShieldPlus } from "lucide-react";
import { features, site } from "@/lib/config";
import { LAUNCHES } from "@/lib/launch";
import { pageMetadata } from "@/lib/pages";
import { PageHeader } from "@/components/ui";
import { ComingSoon } from "@/components/launch/ComingSoon";
import { ProtectPreview } from "@/components/launch/Previews";
import { ProtectSetup } from "@/components/launch/ProtectSetup";

export const metadata: Metadata = pageMetadata("protect");

const launch = LAUNCHES.find((l) => l.key === "protect")!;

export default function ProtectPage() {
  if (!features.protect) {
    return (
      <ComingSoon
        launch={launch}
        points={["A URL per chain for any wallet with an editable network RPC field; no download involved.", "Before forwarding, each transaction is simulated and compared with the ScamSniffer address list and the danger rules Warden uses.", "Dangerous ones bounce with an explanation your wallet displays; the rest carry on to the node untouched."]}
        preview={<ProtectPreview />}
        meanwhile={{ href: "/extension", label: "Install the extension instead" }}
      />
    );
  }
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<ShieldPlus className="size-7 text-accent" aria-hidden />} title="Protect RPC" lead="Put one URL in your wallet network settings. Transactions get screened on the way to the node, and a drain bounces back with the reason." />
      <ProtectSetup siteUrl={site.url} />
    </div>
  );
}
