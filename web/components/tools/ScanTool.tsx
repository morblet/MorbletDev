"use client";

import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, ClipboardPaste, FileCode2, FolderOpen, GitBranch } from "lucide-react";
import { MAX_FILE_BYTES, looksBinary, normalizePath, scanFiles, shouldScan, unreadDir, type ScanFinding, type ScanReport, type Severity, type SourceFile } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { Button, ErrorBox, Label, SeverityTag, Skeleton, VerdictBanner, inputClass } from "../ui";

type Tab = "github" | "folder" | "paste";
type Result = ScanReport & { target: string; skippedCount?: number };

const MAX_FILES = 4000;
const MAX_BYTES = 40_000_000;

async function readFolder(list: FileList): Promise<{ files: SourceFile[]; root: string; truncated: boolean; unreadDirs: string[] }> {
  const files: SourceFile[] = [];
  const unread = new Set<string>();
  let total = 0;
  let truncated = false;
  const all = Array.from(list);
  const first = all[0];
  const root = (first?.webkitRelativePath || first?.name || "folder").split("/")[0] || "folder";
  for (const f of all) {
    const parts = normalizePath(f.webkitRelativePath || f.name).split("/");
    const rel = (parts.length > 1 ? parts.slice(1).join("/") : parts[0]) || f.name;
    const reason = shouldScan(rel);
    if (reason === "ignored") {
      const dir = unreadDir(rel);
      if (dir) unread.add(dir);
      continue;
    }
    if (files.length >= MAX_FILES || total > MAX_BYTES) {
      truncated = true;
      break;
    }
    if (reason === "binary") {
      files.push({ path: rel, content: "", binary: true, size: f.size });
      continue;
    }
    if (f.size > MAX_FILE_BYTES) {
      files.push({ path: rel, content: "", size: f.size });
      continue;
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    total += bytes.length;
    if (looksBinary(bytes)) files.push({ path: rel, content: "", binary: true, size: f.size });
    else files.push({ path: rel, content: new TextDecoder().decode(bytes), size: f.size });
  }
  return { files, root, truncated, unreadDirs: [...unread] };
}

export function ScanTool({ terminal }: { terminal?: ReactNode }) {
  const [tab, setTab] = useState<Tab>("github");
  const [url, setUrl] = useState("");
  const [pasteName, setPasteName] = useState("SKILL.md");
  const [paste, setPaste] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  async function run(fn: () => Promise<Result>, canRetry: boolean) {
    setRetry(canRetry ? () => () => void run(fn, canRetry) : null);
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      setResult(await fn());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  function scanGithub(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return setError("Give a GitHub link, for example github.com/owner/repo.");
    const body = JSON.stringify({ url: url.trim() });
    void run(() => api<Result>("/api/scan/github", { method: "POST", headers: { "content-type": "application/json" }, body }, 1), true);
  }

  function scanFolder(list: FileList | null) {
    if (!list?.length) return;
    void run(async () => {
      const { files, root, truncated, unreadDirs } = await readFolder(list);
      if (!files.length && !unreadDirs.length) throw new Error("No readable files in that folder.");
      const r = scanFiles(files, { truncated, unreadDirs });
      return { ...r, target: `${root}/ (local folder)` };
    }, false);
  }

  function scanPaste(e: FormEvent) {
    e.preventDefault();
    if (!paste.trim()) return setError("Paste the file contents first.");
    const name = normalizePath(pasteName.trim() || "SKILL.md");
    void run(async () => ({ ...scanFiles([{ path: name, content: paste }]), target: name }), false);
  }

  const tabs: { id: Tab; label: string; icon: typeof GitBranch }[] = [
    { id: "github", label: "GitHub link", icon: GitBranch },
    { id: "folder", label: "Folder", icon: FolderOpen },
    { id: "paste", label: "Paste", icon: ClipboardPaste },
  ];

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <div className="min-w-0">
        <div role="tablist" aria-label="What to scan" className="mb-5 inline-flex rounded-[var(--radius-ctl)] border border-line bg-raised p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setError(null);
              }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-ctl)] px-3 text-sm transition-colors ${tab === t.id ? "bg-surface-2 text-text" : "text-muted hover:text-text"}`}
            >
              <t.icon className="size-4" aria-hidden />
              {t.label}
            </button>
          ))}
        </div>

        {tab === "github" && (
          <form onSubmit={scanGithub} className="space-y-3" noValidate>
            <Label htmlFor="gh" hint="Public repos only">
              Repository or folder link
            </Label>
            <input id="gh" className={inputClass} placeholder="github.com/owner/repo/tree/main/skills/my-skill" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} autoComplete="off" />
            <Button type="submit" loading={loading} className="w-full sm:w-auto">
              Scan repository
            </Button>
            <p className="text-sm text-faint">Large repo? Point at a single folder with /tree/&lt;branch&gt;/&lt;folder&gt;, or run the CLI.</p>
          </form>
        )}

        {tab === "folder" && (
          <div className="space-y-3">
            <input
              ref={(el) => {
                folderRef.current = el;
                // Folder picking is non-standard but supported by every major browser.
                el?.setAttribute("webkitdirectory", "");
              }}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              multiple
              onChange={(e) => {
                scanFolder(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => folderRef.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-[var(--radius-card)] border border-dashed border-line-strong bg-raised px-6 py-10 text-center transition-colors hover:border-accent/60 disabled:opacity-60"
            >
              <FolderOpen className="size-7 text-accent" aria-hidden />
              <span className="font-semibold text-text">Choose a folder</span>
              <span className="text-sm text-muted">Read in your browser. Nothing is uploaded.</span>
            </button>
          </div>
        )}

        {tab === "paste" && (
          <form onSubmit={scanPaste} className="space-y-3" noValidate>
            <div>
              <Label htmlFor="pname" hint="Changes which checks apply">
                File name
              </Label>
              <input id="pname" className={`${inputClass} font-mono`} value={pasteName} onChange={(e) => setPasteName(e.target.value)} spellCheck={false} />
            </div>
            <div>
              <Label htmlFor="ptext">Contents</Label>
              <textarea id="ptext" className={`${inputClass} h-56 resize-y font-mono text-[13px]`} placeholder="Paste SKILL.md, a script or an MCP config" value={paste} onChange={(e) => setPaste(e.target.value)} spellCheck={false} />
            </div>
            <Button type="submit" loading={loading} className="w-full sm:w-auto">
              Scan text
            </Button>
          </form>
        )}

        {terminal && <div className="mt-8">{terminal}</div>}
      </div>

      <div aria-live="polite" className="min-w-0">
        {loading && <ScanSkeleton />}
        {error && <ErrorBox onRetry={retry ?? undefined}>{error}</ErrorBox>}
        {result && <ScanResult r={result} />}
        {!loading && !error && !result && <ScanEmpty />}
      </div>
    </div>
  );
}

function ScanEmpty() {
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-raised p-6">
      <p className="font-semibold text-text">On the lookout for</p>
      <ul className="mt-3 grid gap-2 text-sm text-muted sm:grid-cols-2">
        <li>Code opening wallet files, seed phrases or .env keys</li>
        <li>Data shipped off to webhooks, pastebins or chat bots</li>
        <li>Instructions to the agent hidden from you</li>
        <li>Invisible Unicode and encoded blobs</li>
        <li>Downloaded scripts piped straight into a shell</li>
        <li>Install hooks and MCP packages without a pinned version</li>
        <li>Clipboard address swaps and baked-in recipients</li>
        <li>Reverse shells, miners and code that hides to survive reboots</li>
      </ul>
    </div>
  );
}

function ScanSkeleton() {
  return (
    <div className="space-y-3" aria-label="Scanning">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

const ORDER: Severity[] = ["danger", "warning", "info"];

function ScanResult({ r }: { r: Result }) {
  const [showInfo, setShowInfo] = useState(false);
  const byFile = useMemo(() => {
    const m = new Map<string, ScanFinding[]>();
    for (const f of r.findings) {
      if (f.severity === "info" && !showInfo) continue;
      m.set(f.file, [...(m.get(f.file) ?? []), f]);
    }
    const worst = (l: ScanFinding[]) => Math.min(...l.map((f) => ORDER.indexOf(f.severity)));
    return [...m.entries()].sort((a, b) => worst(a[1]) - worst(b[1]));
  }, [r, showInfo]);
  const skipped = r.skippedCount ?? r.skipped.length;
  const title = r.verdict === "danger" ? "Don't install this" : r.verdict === "review" ? "Read the flagged lines first" : "Nothing unusual found";

  return (
    <div className="space-y-4">
      <VerdictBanner verdict={r.verdict} title={title}>
        <span className="break-all font-mono text-[13px] text-text">{r.target}</span>
        <span className="mx-2 text-faint">·</span>
        {r.filesScanned} file{r.filesScanned === 1 ? "" : "s"} checked
        {skipped > 0 && `, ${skipped} skipped`}
        {r.truncated && ". The list was trimmed; the CLI shows everything."}
      </VerdictBanner>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-[var(--radius-ctl)] bg-danger-bg px-2 py-1 text-danger">{r.counts.danger} danger</span>
        <span className="rounded-[var(--radius-ctl)] bg-warning-bg px-2 py-1 text-warning">{r.counts.warning} review</span>
        <button type="button" onClick={() => setShowInfo((v) => !v)} className="rounded-[var(--radius-ctl)] bg-info-bg px-2 py-1 text-info hover:brightness-110" aria-pressed={showInfo}>
          {r.counts.info} notes {showInfo ? "shown" : "hidden"}
        </button>
      </div>

      {byFile.length === 0 && r.counts.info > 0 && !showInfo && <p className="text-sm text-muted">Only notes were found. Show them with the button above.</p>}

      <ul className="space-y-3">
        {byFile.map(([file, list]) => (
          <li key={file} className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-raised">
            <p className="flex items-center gap-2 border-b border-line px-4 py-2.5 font-mono text-[13px] text-text">
              <FileCode2 className="size-4 shrink-0 text-faint" aria-hidden />
              <span className="truncate" title={file}>
                {file}
              </span>
            </p>
            <ul className="divide-y divide-line">
              {list.map((f, i) => (
                <li key={`${f.rule}-${f.line}-${i}`} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityTag severity={f.severity} />
                    <span className="text-sm font-semibold text-text">{f.title}</span>
                    {f.line > 0 && <span className="font-mono text-xs text-faint">line {f.line}</span>}
                  </div>
                  <p className="mt-1 text-sm text-muted">{f.detail}</p>
                  {f.excerpt && f.line > 0 && <pre className="mt-2 overflow-x-auto rounded-[var(--radius-ctl)] bg-bg px-3 py-2 font-mono text-[12px] text-muted">{f.excerpt}</pre>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      <details className="group rounded-[var(--radius-card)] border border-line">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm text-muted hover:text-text">
          {r.checks.length} checks ran
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="grid gap-x-6 gap-y-1 border-t border-line px-4 py-3 text-sm text-faint sm:grid-cols-2">
          {r.checks.map((c) => (
            <li key={c.id}>{c.title}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
