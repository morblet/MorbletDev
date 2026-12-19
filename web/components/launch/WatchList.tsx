"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import type { WatchEntry, WatchState, WatchStatus } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { Button, CopyButton, ErrorBox, Skeleton } from "../ui";

interface Row extends WatchEntry {
  status: WatchStatus;
  error: string | null;
}

const STATE: Record<WatchState, { label: string; cls: string }> = {
  clear: { label: "Nothing unusual", cls: "text-clear bg-clear-bg" },
  review: { label: "Review", cls: "text-warning bg-warning-bg" },
  danger: { label: "Danger", cls: "text-danger bg-danger-bg" },
  worse: { label: "Got worse", cls: "text-danger bg-danger-bg" },
  error: { label: "Not scanned", cls: "text-muted bg-surface-2" },
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

export function WatchList({ siteUrl }: { siteUrl: string }) {
  const q = useQuery({ queryKey: ["watch"], queryFn: () => api<{ entries: Row[] }>("/api/watch"), retry: 1 });
  if (q.isPending) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  }
  if (q.error) return <ErrorBox onRetry={() => q.refetch()}>{errorText(q.error)}</ErrorBox>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line">
      {q.data.entries.map((e) => (
        <WatchRow key={e.id} row={e} siteUrl={siteUrl} />
      ))}
    </ul>
  );
}

function WatchRow({ row, siteUrl }: { row: Row; siteUrl: string }) {
  const [live, setLive] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const r = live ?? row;
  const s = STATE[r.status.state];
  const cur = r.status.current;
  const host = siteUrl.replace(/\/$/, "");
  const badge = `[![Scanned by Morblet](${host}/badge/${r.id}.svg)](${host}/watch#${r.id})`;

  async function refresh() {
    setBusy(true);
    setErr(null);
    try {
      setLive(await api<Row>(`/api/watch/${r.id}`, undefined, 0));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li id={r.id} className="scroll-mt-24 bg-raised px-4 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-text">{r.name}</span>
            <span className="font-mono text-[11px] uppercase tracking-wider text-faint">{r.kind === "mcp" ? "MCP server" : "Agent skill"}</span>
          </p>
          <a href={r.url} target="_blank" rel="noreferrer noopener" className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs text-muted hover:text-text">
            {r.url.replace(/^https:\/\//, "")} <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:justify-end">
          <span className={`rounded-[2px] px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>
          <span className="text-xs text-faint">
            {cur ? (
              <>
                {cur.danger} danger · {cur.warning} review · {cur.files} files · {day(cur.at)}
              </>
            ) : (
              r.status.text
            )}
          </span>
          <Button variant="ghost" className="h-8 px-2" onClick={refresh} loading={busy} aria-label={`Rescan ${r.name} now`}>
            {!busy && <RefreshCw className="size-3.5" aria-hidden />}
          </Button>
        </div>
      </div>
      {r.status.state === "worse" && r.status.previous && (
        <p className="mt-2 text-sm text-danger">
          A step down from the {day(r.status.previous.at)} scan
          {r.status.newRules.length ? `, with new hits for ${r.status.newRules.join(", ")}` : ""}. Read the repository before you install or update it.
        </p>
      )}
      {(err || r.error) && <p className="mt-2 text-xs text-warning">{err ?? `Last rescan failed: ${r.error}`}</p>}
      <div className="mt-3 flex items-center gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/badge/${r.id}.svg`} alt={`Skill Watch badge for ${r.name}`} height={20} className="h-5" />
        <code className="hidden min-w-0 truncate font-mono text-[11px] text-faint sm:block">{badge}</code>
        <CopyButton value={badge} label="Copy badge Markdown" />
      </div>
    </li>
  );
}
