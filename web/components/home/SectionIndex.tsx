"use client";

import { useEffect, useState } from "react";

export interface IndexItem {
  id: string;
  label: string;
}

/** Fixed section index on wide screens: numbered, follows the scroll, jumps on click. */
export function SectionIndex({ items }: { items: IndexItem[] }) {
  const [active, setActive] = useState(items[0]?.id);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-40% 0px -55% 0px" },
    );
    for (const i of items) {
      const el = document.getElementById(i.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [items]);

  return (
    <nav aria-label="Sections on this page" className="fixed left-5 top-1/2 z-30 hidden -translate-y-1/2 2xl:block">
      <ol className="space-y-2.5">
        {items.map((i, n) => {
          const on = i.id === active;
          return (
            <li key={i.id}>
              <a href={`#${i.id}`} className="group flex items-center gap-2.5" aria-current={on ? "true" : undefined}>
                <span className={`font-mono text-[11px] tabular transition-colors ${on ? "text-accent" : "text-faint group-hover:text-muted"}`}>{String(n + 1).padStart(2, "0")}</span>
                <span className={`h-px transition-all ${on ? "w-8 bg-accent" : "w-4 bg-line-strong group-hover:w-6"}`} />
                <span className={`text-xs transition-opacity ${on ? "text-text opacity-100" : "text-muted opacity-0 group-hover:opacity-100"}`}>{i.label}</span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
