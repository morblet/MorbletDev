"use client";

import { useEffect, useRef, useState } from "react";

export interface DocsNavGroup {
  label: string;
  items: { id: string; name: string; short: string }[];
}

/**
 * The section you are reading: the last one whose top has passed a line just under the sticky bars.
 * At the very bottom of the page the last section wins, since it may be too short to reach the line.
 */
function useActive(ids: string[]): string {
  const key = ids.join("|");
  const [active, setActive] = useState(ids[0] ?? "");
  useEffect(() => {
    const ids = key.split("|");
    // Cheap enough (one rect per section) to run on every scroll event, and works where rAF is paused.
    const measure = () => {
      const line = Math.min(160, window.innerHeight * 0.3);
      let current = ids[0]!;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = ids[ids.length - 1]!;
      setActive(current);
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [key]);
  return active;
}

export function DocsSidebar({ groups }: { groups: DocsNavGroup[] }) {
  const active = useActive(groups.flatMap((g) => g.items.map((i) => i.id)));
  return (
    <nav aria-label="Docs sections" className="sticky top-24 hidden lg:block">
      {groups.map((g) => (
        <div key={g.label} className="mb-6">
          <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{g.label}</p>
          <ul className="border-l border-line">
            {g.items.map((i) => {
              const on = i.id === active;
              return (
                <li key={i.id}>
                  <a
                    href={`#${i.id}`}
                    aria-current={on ? "location" : undefined}
                    className={`-ml-px block border-l py-1.5 pl-4 text-sm transition-colors ${on ? "border-accent font-medium text-text" : "border-transparent text-muted hover:border-line-strong hover:text-text"}`}
                  >
                    {i.name}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Sticky row of section chips for small screens. */
export function DocsChips({ groups }: { groups: DocsNavGroup[] }) {
  const items = groups.flatMap((g) => g.items);
  const active = useActive(items.map((i) => i.id));
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // Keep the active chip in view by scrolling the row only, never the page.
    const row = list.current;
    const chip = document.getElementById(`chip-${active}`);
    if (!row || !chip) return;
    const left = chip.offsetLeft - row.clientWidth / 2 + chip.clientWidth / 2;
    row.scrollTo({ left, behavior: "smooth" });
  }, [active]);
  return (
    <nav aria-label="Docs sections" className="sticky top-14 z-30 -mx-4 border-b border-line bg-bg/90 backdrop-blur-md sm:-mx-6 lg:hidden">
      <ul ref={list} className="relative flex gap-2 overflow-x-auto px-4 py-2.5 [scrollbar-width:none] sm:px-6">
        {items.map((i) => {
          const on = i.id === active;
          return (
            <li key={i.id} className="shrink-0">
              <a
                id={`chip-${i.id}`}
                href={`#${i.id}`}
                aria-current={on ? "location" : undefined}
                className={`block rounded-[1px] border px-3 py-1 text-[13px] transition-colors ${on ? "border-accent/60 bg-accent/15 text-text" : "border-line text-muted hover:text-text"}`}
              >
                {i.short}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
