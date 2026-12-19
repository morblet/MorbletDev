"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Menu, X } from "lucide-react";
import { TOOLS, TOOL_GROUPS } from "@/lib/tools";
import { LAUNCHES, isLive } from "@/lib/launch";
import { Wordmark } from "./Logo";
import { GitHubLogo } from "./GitHubLogo";
import { XLogo } from "./XLogo";

export function Nav({ xUrl, githubUrl }: { xUrl: string | null; githubUrl: string | null }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);

  // Close the menus when the route changes (state adjusted during render, not in an effect).
  const [menuPath, setMenuPath] = useState(path);
  if (menuPath !== path) {
    setMenuPath(path);
    setOpen(false);
    setToolsOpen(false);
  }

  useEffect(() => {
    if (!toolsOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!toolsRef.current?.contains(e.target as Node)) setToolsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setToolsOpen(false);
        toolsRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [toolsOpen]);

  const onTool = TOOLS.some((t) => t.href === path) || LAUNCHES.some((l) => path === l.href || path.startsWith(`${l.href}/`));
  const linkClass = (active: boolean) => `rounded-[var(--radius-ctl)] px-3 py-1.5 text-sm transition-colors ${active ? "text-text" : "text-muted hover:text-text"}`;

  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-bg/85 backdrop-blur-md">
      <nav className="relative mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6" aria-label="Main">
        <Link href="/" aria-label="Morblet home" className="shrink-0">
          <Wordmark />
        </Link>
        <div className="hidden items-center gap-1 md:flex">
          <div ref={toolsRef} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setToolsOpen(false)}>
            <button
              type="button"
              aria-expanded={toolsOpen}
              aria-controls="tools-menu"
              onClick={() => setToolsOpen((o) => !o)}
              className={`inline-flex items-center gap-1 ${linkClass(onTool || toolsOpen)}`}
            >
              Tools
              <ChevronDown className={`size-3.5 transition-transform ${toolsOpen ? "rotate-180" : ""}`} aria-hidden />
            </button>
            {toolsOpen && (
              <div id="tools-menu" className="hf-rise absolute left-4 right-4 top-full mt-2 rounded-[var(--radius-card)] border sm:left-6 sm:right-6 lg:right-auto lg:w-[760px] border-line bg-raised p-2 shadow-2xl shadow-black/50">
                <div className="grid grid-cols-3 gap-1">
                  {TOOL_GROUPS.map((g, gi) => (
                    <div key={g.name} className="p-2">
                      <p className="px-2 pb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
                        <span className="text-accent">0{gi + 1}</span> {g.name}
                      </p>
                      <ul>
                        {TOOLS.filter((t) => t.group === g.name).map((t) => (
                          <li key={t.href}>
                            <Link
                              href={t.href}
                              aria-current={path === t.href ? "page" : undefined}
                              className={`group flex gap-3 rounded-[var(--radius-ctl)] p-2 transition-colors hover:bg-surface ${path === t.href ? "bg-surface" : ""}`}
                            >
                              <span className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-ctl)] border border-line bg-surface-2 transition-colors group-hover:border-accent/40">
                                <t.icon className="size-4 text-accent" aria-hidden />
                              </span>
                              <span className="min-w-0">
                                <span className="block text-sm font-medium text-text">{t.name}</span>
                                <span className="mt-0.5 block text-xs leading-5 text-muted">{t.blurb}</span>
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                <div className="mt-1 border-t border-line p-2">
                  <p className="px-2 pb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">
                    <span className="text-accent">04</span> On the bench
                  </p>
                  <ul className="grid grid-cols-3 gap-1">
                    {LAUNCHES.map((l) => (
                      <li key={l.href}>
                        <Link href={l.href} aria-current={path === l.href ? "page" : undefined} className={`group flex items-center gap-2 rounded-[var(--radius-ctl)] p-2 text-sm transition-colors hover:bg-surface ${path === l.href ? "bg-surface" : ""}`}>
                          <l.icon className="size-4 shrink-0 text-accent" aria-hidden />
                          <span className="min-w-0 truncate text-text">{l.name}</span>
                          <LaunchTag live={isLive(l.key)} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
          <Link href="/warden" className={linkClass(path === "/warden")} aria-current={path === "/warden" ? "page" : undefined}>
            Warden
          </Link>
          <Link href="/exit" className={linkClass(path === "/exit")} aria-current={path === "/exit" ? "page" : undefined}>
            Panic Button
          </Link>
          <Link href="/extension" className={linkClass(path === "/extension")} aria-current={path === "/extension" ? "page" : undefined}>
            Extension
          </Link>
          <Link href="/docs" className={linkClass(path === "/docs")} aria-current={path === "/docs" ? "page" : undefined}>
            Docs
          </Link>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {xUrl && (
            <a href={xUrl} target="_blank" rel="noreferrer noopener" aria-label="Morblet on X" className="inline-flex size-9 items-center justify-center rounded-[var(--radius-ctl)] text-muted transition-colors hover:bg-surface hover:text-text">
              <XLogo className="size-4" />
            </a>
          )}
          {githubUrl && (
            <a href={githubUrl} target="_blank" rel="noreferrer noopener" aria-label="Morblet source code on GitHub" title="Source code on GitHub" className="inline-flex size-9 items-center justify-center rounded-[var(--radius-ctl)] text-muted transition-colors hover:bg-surface hover:text-text">
              <GitHubLogo className="size-4" />
            </a>
          )}
          <button
            type="button"
            className="inline-flex size-9 items-center justify-center rounded-[var(--radius-ctl)] text-muted hover:bg-surface hover:text-text md:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </nav>
      {open && (
        <div className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-line bg-bg md:hidden">
          <div className="mx-auto max-w-6xl px-4 py-3">
            {TOOL_GROUPS.map((g) => (
              <div key={g.name} className="mb-3">
                <p className="px-2 pb-1 pt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{g.name}</p>
                <ul>
                  {TOOLS.filter((t) => t.group === g.name).map((t) => (
                    <li key={t.href}>
                      <Link
                        href={t.href}
                        aria-current={path === t.href ? "page" : undefined}
                        className={`flex items-center gap-3 rounded-[var(--radius-ctl)] px-2 py-2.5 text-sm text-text hover:bg-surface ${path === t.href ? "bg-surface" : ""}`}
                      >
                        <t.icon className="size-4 text-accent" aria-hidden />
                        {t.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="mb-3">
              <p className="px-2 pb-1 pt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">On the bench</p>
              <ul>
                {LAUNCHES.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} aria-current={path === l.href ? "page" : undefined} className={`flex items-center gap-3 rounded-[var(--radius-ctl)] px-2 py-2.5 text-sm text-text hover:bg-surface ${path === l.href ? "bg-surface" : ""}`}>
                      <l.icon className="size-4 text-accent" aria-hidden />
                      {l.name}
                      <LaunchTag live={isLive(l.key)} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <Link href="/extension" className="flex items-center gap-3 border-t border-line px-2 py-3 text-sm text-muted hover:text-text">
              Browser extension
            </Link>
            <Link href="/docs" className="flex items-center gap-3 border-t border-line px-2 py-3 text-sm text-muted hover:text-text">
              Docs
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}

function LaunchTag({ live }: { live: boolean }) {
  return <span className={`ml-auto shrink-0 rounded-[2px] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${live ? "bg-clear-bg text-clear" : "bg-accent/15 text-accent"}`}>{live ? "New" : "Soon"}</span>;
}
