"use client";

import { useState, type FormEvent } from "react";
import { analyzeLink, type LinkReport } from "@morblet/core";
import { api } from "@/lib/api";
import { Button, FlagList, Label, Skeleton, VerdictBanner, inputClass } from "../ui";

type Result = LinkReport & { listChecked: boolean; listSize: number };

export function LinkTool() {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = url.trim();
    if (!value) return;
    setLoading(true);
    try {
      setResult(await api<Result>(`/api/link?url=${encodeURIComponent(value)}`));
    } catch {
      // The look-alike checks run offline; only the phishing list needs the server.
      setResult({ ...analyzeLink(value), listChecked: false, listSize: 0 });
    } finally {
      setLoading(false);
    }
  }

  const title = result ? (result.verdict === "danger" ? "Don't open this" : result.verdict === "review" ? "Be careful with this link" : "Nothing unusual found") : "";

  return (
    <div className="max-w-2xl space-y-6">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Label htmlFor="url">Link</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input id="url" className={`${inputClass} font-mono`} placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} autoComplete="off" inputMode="url" />
          <Button type="submit" loading={loading} disabled={!url.trim()} className="shrink-0 sm:w-32">
            Check
          </Button>
        </div>
        <p className="text-sm text-faint">Morblet never visits the page; it only reads the address.</p>
      </form>

      <div aria-live="polite" className="space-y-4">
        {loading && !result && <Skeleton className="h-24 w-full" />}
        {result && (
          <>
            <VerdictBanner verdict={result.verdict} title={title}>
              {result.host ? <span className="break-all font-mono text-[13px] text-text">{result.host}</span> : "That is not a web address."}
              {result.impersonates && <span> · looks like {result.impersonates}</span>}
              {result.official && <span> · official domain of {result.official}</span>}
            </VerdictBanner>
            <FlagList flags={result.flags} />
            <p className="text-sm text-faint">
              {result.listChecked
                ? `Compared with ${result.listSize.toLocaleString("en-US")} listed phishing domains from the open eth-phishing-detect list, plus the near-copy rules.`
                : "The phishing list is unavailable at the moment, so only the near-copy rules ran. Retry for the full check."}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
