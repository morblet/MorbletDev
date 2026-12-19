"use client";

import { CHAINS } from "@morblet/core";
import { ChainLogo } from "./ChainLogo";

export function ChainPicker({ value, onChange, id }: { value: number; onChange: (id: number) => void; id?: string }) {
  return (
    <div id={id} role="radiogroup" aria-label="Chain" className="flex flex-wrap gap-1.5">
      {CHAINS.map((c) => {
        const on = c.id === value;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(c.id)}
            className={`inline-flex h-9 items-center gap-2 rounded-[var(--radius-ctl)] border px-3 text-sm transition-colors ${
              on ? "border-accent/70 bg-surface-2 text-text" : "border-line bg-raised text-muted hover:border-line-strong hover:text-text"
            }`}
          >
            <ChainLogo chainId={c.id} size={16} />
            {c.short}
          </button>
        );
      })}
    </div>
  );
}
