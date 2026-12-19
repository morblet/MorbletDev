import { Download } from "lucide-react";
import release from "@/lib/extension-release.json";

/** Steps for loading the unpacked build from this site's zip. */
export const UNPACKED_STEPS = [
  "Grab the zip and extract it.",
  "Visit chrome://extensions, or brave://extensions and edge://extensions in those browsers.",
  "Flip the Developer mode switch in the top right corner.",
  "Press Load unpacked and choose the morblet-extension folder.",
  "Pin Morblet next to the address bar; its popup can switch it off.",
];

export function StepList({ steps }: { steps: string[] }) {
  return (
    <ol className="mt-5 space-y-2.5 text-sm text-muted">
      {steps.map((s, i) => (
        <li key={s} className="flex gap-3">
          <span className="grid size-5 shrink-0 place-items-center rounded-[2px] bg-accent/15 font-mono text-[11px] text-accent">{i + 1}</span>
          <span className="leading-6">{s}</span>
        </li>
      ))}
    </ol>
  );
}

/** The unpacked build for developers: zip link, steps and checksum. Lives in /docs once a store listing exists. */
export function ExtensionDevInstall() {
  return (
    <div>
      <a href={release.file} download className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:text-accent-strong">
        <Download className="size-4" aria-hidden />
        morblet-extension.zip · v{release.version} · {Math.round(release.bytes / 1024)} KB
      </a>
      <StepList steps={UNPACKED_STEPS} />
      <p className="mt-4 break-all text-xs text-faint">
        SHA-256 <span className="font-mono">{release.sha256}</span>
      </p>
    </div>
  );
}
