import { Download } from "lucide-react";
import { cli } from "@/lib/config";
import release from "@/lib/cli-release.json";

/** Install instructions that are true today: npm once published, otherwise the single-file download. */
export function CliInstall({ example, note }: { example: string; note?: string }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-line p-4">
      <p className="text-sm font-semibold text-text">Command line</p>
      {!cli.published && (
        <a href="/morblet.mjs" download className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-accent hover:text-accent-strong">
          <Download className="size-4" aria-hidden />
          morblet.mjs v{release.version} · {(release.bytes / 1_000_000).toFixed(1)} MB · Node 20+
        </a>
      )}
      <pre className="mt-3 overflow-x-auto rounded-[var(--radius-ctl)] bg-bg px-3 py-2 font-mono text-[13px] text-muted">
        {cli.run} {example}
      </pre>
      {!cli.published && (
        <p className="mt-2 break-all text-xs text-faint">
          SHA-256 <span className="font-mono">{release.sha256}</span>
        </p>
      )}
      {note && <p className="mt-2 text-sm text-faint">{note}</p>}
    </div>
  );
}
