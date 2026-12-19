"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { XLogo } from "../XLogo";

/** Copy the result link, or open an X post with it. Nothing is posted without the user. */
export function ShareBar({ path, text }: { path: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const url = typeof window === "undefined" ? path : new URL(path, window.location.origin).href;
  const intent = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() =>
          navigator.clipboard
            ?.writeText(new URL(path, window.location.origin).href)
            .then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            })
            .catch(() => {})
        }
        className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-ctl)] border border-line-strong px-3 text-sm font-medium text-text transition-colors hover:bg-surface"
      >
        {copied ? <Check className="size-4 text-clear" aria-hidden /> : <Link2 className="size-4" aria-hidden />}
        {copied ? "Link copied" : "Copy link"}
      </button>
      <a href={intent} target="_blank" rel="noreferrer noopener" className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-ctl)] border border-line-strong px-3 text-sm font-medium text-text transition-colors hover:bg-surface">
        <XLogo className="size-3.5" /> Share on X
      </a>
    </div>
  );
}
