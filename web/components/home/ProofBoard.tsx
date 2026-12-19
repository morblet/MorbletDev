"use client";

import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { CHAINS, sortFlags, type ScanFinding, type Severity, type Verdict } from "@morblet/core";
import { api } from "@/lib/api";
import { site } from "@/lib/config";

type Probe = { status: "wait" } | { status: "ok"; ms: number; text: string } | { status: "fail"; text: string };

interface Endpoint {
  method: "GET" | "POST";
  path: string;
  what: string;
  curl: string;
  run: () => Promise<string>;
}

const origin = site.url.replace(/\/$/, "");

const ENDPOINTS: Endpoint[] = [
  {
    method: "GET",
    path: "/api/phishing",
    what: "Phishing list in use",
    curl: `curl ${origin}/api/phishing`,
    run: async () => {
      const r = await api<{ size: number; loadedAt: string }>("/api/phishing", undefined, 0);
      return `${r.size.toLocaleString("en-US")} domains, loaded ${r.loadedAt.slice(11, 16)} UTC`;
    },
  },
  {
    method: "POST",
    path: "/api/rpc?chain=4663",
    what: "Read-only chain access",
    curl: `curl -X POST '${origin}/api/rpc?chain=4663' -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}'`,
    run: async () => {
      const r = await api<{ result?: string; error?: { message?: string } }>("/api/rpc?chain=4663", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) }, 0);
      if (!r.result) throw new Error(r.error?.message ?? "No block number");
      return `Robinhood Chain block ${BigInt(r.result).toLocaleString("en-US")}`;
    },
  },
  {
    method: "GET",
    path: "/api/signatures?s=0x095ea7b3",
    what: "Function names",
    curl: `curl '${origin}/api/signatures?s=0x095ea7b3'`,
    run: async () => {
      const r = await api<{ signatures: Record<string, string[]> }>("/api/signatures?s=0x095ea7b3", undefined, 0);
      return r.signatures["0x095ea7b3"]?.[0] ?? "No match";
    },
  },
  {
    method: "GET",
    path: "/api/link?url=…",
    what: "Link check",
    curl: `curl '${origin}/api/link?url=https://example.org'`,
    run: async () => {
      const r = await api<{ verdict: Verdict; listChecked?: boolean }>("/api/link?url=https://example.org", undefined, 0);
      return `example.org is ${r.verdict === "clear" ? "clean" : r.verdict}${r.listChecked === false ? " (list not loaded)" : ""}`;
    },
  },
];

interface ScanProof {
  target: string;
  url: string;
  at: string;
  verdict: Verdict;
  filesScanned: number;
  bytesScanned: number;
  counts: Record<Severity, number>;
  findings: ScanFinding[];
  findingsCount: number;
  checks: { id: string; title: string }[];
}

const SEV: Record<Severity, string> = { danger: "text-danger", warning: "text-warning", info: "text-info" };
const VERDICT: Record<Verdict, string> = { danger: "Danger", review: "Review", clear: "Nothing found" };

/** Proof section: public endpoints probed live from this page, and one real scan of a public skills repo. */
export function ProofBoard() {
  const [probes, setProbes] = useState<Probe[]>(ENDPOINTS.map(() => ({ status: "wait" })));
  const [scan, setScan] = useState<ScanProof | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    ENDPOINTS.forEach((e, i) => {
      const t = performance.now();
      e.run().then(
        (text) => setProbes((p) => p.map((x, j) => (j === i ? { status: "ok", ms: Math.round(performance.now() - t), text } : x))),
        (err: Error) => setProbes((p) => p.map((x, j) => (j === i ? { status: "fail", text: err.message } : x))),
      );
    });
    api<ScanProof>("/api/proof/scan", undefined, 1).then(setScan, (e: Error) => setScanError(e.message));
  }, []);

  return (
    <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-bg">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Live calls from this tab to the public API</p>
          <span className="font-mono text-[11px] text-faint">{CHAINS.length} chains</span>
        </div>
        <ul className="divide-y divide-line">
          {ENDPOINTS.map((e, i) => {
            const p = probes[i]!;
            return (
              <li key={e.path} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="w-11 shrink-0 font-mono text-[11px] text-accent">{e.method}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-text">{e.path}</span>
                  <span className={`shrink-0 font-mono text-[11px] ${p.status === "ok" ? "text-clear" : p.status === "fail" ? "text-danger" : "text-faint"}`}>
                    {p.status === "ok" ? `200 · ${p.ms} ms` : p.status === "fail" ? "error" : "…"}
                  </span>
                </div>
                <p className="mt-1 pl-14 text-xs text-muted">
                  {e.what}: <span className={p.status === "fail" ? "text-danger" : "text-text"}>{p.status === "wait" ? "checking" : p.text}</span>
                </p>
                <details className="mt-1 pl-14">
                  <summary className="cursor-pointer text-[11px] text-faint hover:text-muted">curl</summary>
                  <pre className="mt-1 overflow-x-auto rounded-[2px] bg-raised p-2 font-mono text-[11px] text-muted">{e.curl}</pre>
                </details>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-bg">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">A real scan</p>
          <span className="font-mono text-[11px] text-faint">GET /api/proof/scan</span>
        </div>
        {scan ? (
          <div className="flex flex-1 flex-col p-4">
            <a href={scan.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 font-mono text-sm text-text hover:text-accent">
              {scan.target} <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <p className="mt-1 font-mono text-[11px] text-faint">Scanned {scan.at.replace("T", " ").slice(0, 16)} UTC</p>
            <dl className="mt-4 grid grid-cols-3 gap-2">
              {[
                ["Files", scan.filesScanned.toLocaleString("en-US")],
                ["Checks", String(scan.checks.length)],
                ["Findings", scan.findingsCount.toLocaleString("en-US")],
              ].map(([k, v]) => (
                <div key={k} className="rounded-[2px] border border-line bg-raised px-3 py-2">
                  <dt className="text-[11px] text-faint">{k}</dt>
                  <dd className="font-mono text-lg text-text tabular">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-sm text-muted">
              Result: <span className={scan.verdict === "danger" ? "text-danger" : scan.verdict === "review" ? "text-warning" : "text-clear"}>{VERDICT[scan.verdict]}</span> · {scan.counts.danger} high, {scan.counts.warning} medium,{" "}
              {scan.counts.info} info
            </p>
            {scan.findings.length > 0 && (
              <ul className="mt-3 space-y-2 text-xs">
                {sortFlags(scan.findings)
                  .slice(0, 3)
                  .map((f) => (
                    <li key={`${f.file}:${f.line}:${f.rule}`} className="rounded-[2px] border border-line px-3 py-2">
                      <p className={`font-semibold ${SEV[f.severity]}`}>{f.title}</p>
                      <p className="mt-0.5 truncate font-mono text-faint">
                        {f.file}:{f.line}
                      </p>
                    </li>
                  ))}
              </ul>
            )}
            <p className="mt-auto pt-4 text-xs text-faint">A finding points at a line worth reading; it is not a verdict on the whole repository. Try any public repo on the Skill Scan page.</p>
          </div>
        ) : scanError ? (
          <p className="p-4 text-sm text-danger" role="alert">
            The example scan could not run: {scanError}
          </p>
        ) : (
          <div className="space-y-3 p-4" aria-label="Loading the scan">
            <div className="h-4 w-2/3 animate-pulse rounded-[2px] bg-surface-2" />
            <div className="h-16 animate-pulse rounded-[2px] bg-surface-2" />
            <div className="h-10 animate-pulse rounded-[2px] bg-surface-2" />
          </div>
        )}
      </div>
    </div>
  );
}
