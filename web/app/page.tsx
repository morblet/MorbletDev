import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, Siren, Store } from "lucide-react";
import { CHAINS, DEFAULT_POLICY } from "@morblet/core";
import { ChainLogo } from "@/components/ChainLogo";
import { HeroVisual } from "@/components/HeroVisual";
import { CliInstall } from "@/components/CliInstall";
import { DrainStory } from "@/components/home/DrainStory";
import { LiveCheck } from "@/components/home/LiveCheck";
import { PolicyLab } from "@/components/home/PolicyLab";
import { ProofBoard } from "@/components/home/ProofBoard";
import { SectionIndex } from "@/components/home/SectionIndex";
import { extensionStores } from "@/lib/config";
import { TOOLS, TOOL_GROUPS } from "@/lib/tools";
import { LAUNCHES, isLive } from "@/lib/launch";
import cliRelease from "@/lib/cli-release.json";
import extRelease from "@/lib/extension-release.json";

export const dynamic = "force-static";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const NEXT = [
  { name: "Telegram link bot", line: "Screens each link dropped into a group chat." },
  { name: "Panic Button without gas", line: "Evacuates a wallet that has no ETH left to pay fees." },
  { name: "Warden on your phone", line: "Approve or turn down a held agent request away from the desk." },
];

const AGENTS = ["Claude Code", "Codex", "Cursor", "Any MCP agent"];

const WARDEN_POINTS = [
  "The agent asks; it never holds the key, which stays encrypted on your disk.",
  "A dry run and a plain sentence come before any signature.",
  "Blind hashes and EIP-7702 delegations get a flat no.",
];

const EXT_CHECKS = [
  ["Site", "Known phish, near-copy domains, a sign-in meant for someone else"],
  ["Request", "Approvals, permits, Permit2, batches, EIP-7702 and blind hashes"],
  ["Simulation", "Tokens, NFTs and ETH that would leave, plus new approvals"],
  ["Choice", "Reject here, or pass it on to your wallet"],
] as const;

const INDEX = [
  { id: "top", label: "Watch it work" },
  { id: "warden", label: "Agent wallets" },
  { id: "policy", label: "Try a budget" },
  { id: "story", label: "How drains go" },
  { id: "tools", label: "The kit" },
  { id: "extension", label: "In the browser" },
  { id: "panic", label: "Get out" },
  { id: "proof", label: "Open books" },
  { id: "next", label: "On the bench" },
  { id: "start", label: "Your move" },
];

const ETH = (wei: string) => `${Number(BigInt(wei)) / 1e18} ETH`;

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.16em] text-accent">
      <span className="pc-lattice pc-mark shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export default function Home() {
  const extHref = extensionStores.chrome ?? "/extension";
  const extExternal = !!extensionStores.chrome;
  return (
    <>
      <SectionIndex items={INDEX} />

      {/* Hero */}
      <section id="top" className="relative overflow-hidden border-b border-line">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/40 to-transparent" aria-hidden />
        <div className="pc-lattice pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_72%_38%,black,transparent_68%)]" aria-hidden />
        {/* Opening moment: the gate is down when the page appears, then lifts. Hidden with reduced motion. */}
        <div className="pc-gate pc-lattice" aria-hidden>
          <div className="pc-teeth absolute inset-x-0 -bottom-3 h-3" />
        </div>
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:py-24">
          <div className="pc-reveal relative z-10">
            <p className="inline-flex items-center gap-2 rounded-[2px] border border-line bg-raised/70 px-3 py-1 text-xs text-muted">
              <span className="size-1.5 rounded-[1px] bg-clear" aria-hidden />
              No sign-up · Your keys stay yours · Free
            </p>
            <h1 className="pc-display mt-6 text-[68px] text-text sm:text-[92px] lg:text-[112px]">
              Nothing signed
              <br />
              unseen.
            </h1>
            <p className="mt-6 max-w-md text-lg leading-8 text-muted">Morblet reads wallet prompts back to you in plain English, checks agent code for key theft and hands your AI agent a wallet with a hard ceiling.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/scan" className="inline-flex h-11 items-center gap-2 pc-bars rounded-[var(--radius-ctl)] bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-strong">
                Scan agent code <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link href="/wallet" className="inline-flex h-11 items-center gap-2 rounded-[var(--radius-ctl)] border border-line-strong bg-raised/60 px-5 text-sm font-semibold text-text transition-colors hover:border-accent/60 hover:bg-surface">
                Review my approvals
              </Link>
            </div>
            <div className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-faint">
              <span>Chains</span>
              {CHAINS.map((c) => (
                <span key={c.id} className="inline-flex items-center gap-1.5 text-muted">
                  <ChainLogo chainId={c.id} size={16} />
                  {c.short}
                </span>
              ))}
            </div>
          </div>
          <div className="relative">
            <div className="pointer-events-none absolute inset-0 -z-0 hidden opacity-40 lg:block" aria-hidden>
              <HeroVisual />
            </div>
            <div className="relative z-10">
              <LiveCheck />
            </div>
          </div>
        </div>
      </section>

      {/* Warden */}
      <section id="warden" className="scroll-mt-20 border-b border-line bg-raised">
        <div className="pc-rail" aria-hidden />
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-28 sm:px-6 lg:grid-cols-2 lg:items-center">
          <div>
            <Eyebrow>Agent wallets</Eyebrow>
            <h2 className="mt-3 pc-display text-5xl sm:text-6xl">Let the agent pay. Never let it empty you.</h2>
            <p className="mt-5 max-w-md leading-7 text-muted">
              Warden is a wallet on your own machine that AI agents reach over MCP. Small spends inside your budget clear on their own; approvals, unfamiliar contracts and large sums sit until you type <span className="font-mono text-text">approve</span>.
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {AGENTS.map((a) => (
                <li key={a} className="rounded-[2px] border border-line bg-surface px-3 py-1 text-xs text-muted">
                  {a}
                </li>
              ))}
            </ul>
            <ul className="mt-7 space-y-3 text-sm text-muted">
              {WARDEN_POINTS.map((p) => (
                <li key={p} className="flex gap-3">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[2px] bg-accent/15">
                    <Check className="size-3 text-accent" aria-hidden />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
            <Link href="/warden" className="mt-8 inline-flex h-11 items-center gap-2 pc-bars rounded-[var(--radius-ctl)] bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-strong">
              Get Warden running <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <figure className="min-w-0 overflow-hidden rounded-[var(--radius-card)] border border-line-strong bg-bg shadow-2xl shadow-black/40">
            <div className="flex items-center gap-1.5 border-b border-line px-4 py-2.5">
              <span className="size-2 rounded-[1px] bg-line-strong" />
              <span className="size-2 rounded-[1px] bg-line-strong" />
              <span className="size-2 rounded-[1px] bg-line-strong" />
              <figcaption className="ml-2 font-mono text-xs text-faint">~/.morblet/policy.json (defaults)</figcaption>
            </div>
            <pre className="overflow-x-auto p-5 font-mono text-[12.5px] leading-6 text-muted">
              {JSON.stringify(DEFAULT_POLICY, null, 2)}
            </pre>
            <p className="border-t border-line px-5 py-3 text-xs text-faint">
              Out of the box: {ETH(DEFAULT_POLICY.maxNativePerTx)} a transaction and {ETH(DEFAULT_POLICY.maxNativePerDay)} a day, Base and Robinhood Chain only. Change the file, or play with numbers in the next section.
            </p>
          </figure>
        </div>
      </section>

      {/* Interactive policy */}
      <section id="policy" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-28 sm:px-6">
        <Eyebrow>Try a budget</Eyebrow>
        <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <h2 className="max-w-2xl pc-display text-5xl sm:text-6xl">Drag the budget. See what slips through.</h2>
          <p className="max-w-sm text-sm leading-6 text-muted">Six requests an agent could plausibly make, judged live in this tab by the same policy code Warden runs.</p>
        </div>
        <div className="mt-12">
          <PolicyLab />
        </div>
      </section>

      {/* Pinned story */}
      <section id="story" className="scroll-mt-20 border-b border-line bg-raised/40">
        <div className="pc-rail" aria-hidden />
        <div className="mx-auto max-w-6xl px-4 py-28 sm:px-6">
          <Eyebrow>How drains go</Eyebrow>
          <h2 className="mt-3 max-w-3xl pc-display text-5xl sm:text-6xl">A drain has four beats. Morblet sits on every one.</h2>
          <div className="mt-16">
            <DrainStory />
          </div>
        </div>
      </section>

      {/* Tools by moment */}
      <section id="tools" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-28 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Eyebrow>The kit</Eyebrow>
            <h2 className="mt-3 max-w-2xl pc-display text-5xl sm:text-6xl">Eight tools, sorted by where the trouble starts.</h2>
          </div>
          <Link href="/docs" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
            The manual <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>

        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {TOOL_GROUPS.map((g, gi) => (
            <div key={g.name} className="flex flex-col rounded-[var(--radius-card)] border border-line bg-raised">
              <div className="border-b border-line p-5">
                <div className="flex items-baseline justify-between">
                  <p className="text-base font-semibold text-text">{g.name}</p>
                  <span className="font-mono text-sm text-accent">0{gi + 1}</span>
                </div>
                <p className="mt-1.5 text-sm leading-6 text-muted">{g.line}</p>
              </div>
              <ul className="flex-1 p-2">
                {TOOLS.filter((t) => t.group === g.name).map((t) => (
                  <li key={t.href}>
                    <Link href={t.href} className="group flex items-start gap-3.5 rounded-[var(--radius-ctl)] p-3 transition-colors hover:bg-surface">
                      <span className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-ctl)] border border-line bg-surface-2 transition-colors group-hover:border-accent/50 group-hover:bg-accent/10">
                        <t.icon className="size-[18px] text-accent" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2 font-medium text-text">
                          {t.name}
                          <ArrowRight className="size-4 shrink-0 -translate-x-1 text-accent opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" aria-hidden />
                        </span>
                        <span className="mt-0.5 block text-sm leading-6 text-muted">{t.line}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Extension */}
      <section id="extension" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-28 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-[1fr_440px] lg:items-center">
          <div>
            <Eyebrow>In the browser</Eyebrow>
            <h2 className="mt-3 pc-display text-5xl sm:text-6xl">A pause between the site and your wallet.</h2>
            <p className="mt-5 max-w-lg leading-7 text-muted">
              Signing requests stop in a Morblet window first. It runs the same check as the live panel up top, a site lookup, a sentence and a dry run, and lets you decide.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <a
                href={extHref}
                {...(extExternal ? { target: "_blank", rel: "noreferrer noopener" } : {})}
                className="inline-flex h-11 items-center gap-2 pc-bars rounded-[var(--radius-ctl)] bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-strong"
              >
                {extExternal ? (
                  <>
                    <Store className="size-4" aria-hidden /> Add to Chrome
                  </>
                ) : (
                  <>
                    Install the extension <ArrowRight className="size-4" aria-hidden />
                  </>
                )}
              </a>
              <span className="font-mono text-xs text-faint">v{extRelease.version} · Chrome, Brave, Edge</span>
            </div>
          </div>
          <figure className="overflow-hidden rounded-[var(--radius-card)] border border-line-strong bg-bg shadow-2xl shadow-black/40">
            <figcaption className="border-b border-line bg-raised px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Inside the Morblet window</figcaption>
            <dl className="divide-y divide-line">
              {EXT_CHECKS.map(([k, v], i) => (
                <div key={k} className="grid grid-cols-[28px_96px_1fr] gap-3 px-4 py-3.5 text-sm">
                  <span className="font-mono text-xs text-faint">0{i + 1}</span>
                  <dt className="font-semibold text-text">{k}</dt>
                  <dd className="text-muted">{v}</dd>
                </div>
              ))}
            </dl>
          </figure>
        </div>
      </section>


      {/* Panic */}
      <section id="panic" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-28 sm:px-6">
        <div className="flex flex-col gap-6 rounded-[var(--radius-card)] border border-danger/30 bg-danger-bg p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div className="flex gap-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-ctl)] border border-danger/40 bg-bg/40">
              <Siren className="size-5 text-danger" aria-hidden />
            </span>
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-danger">Get out</p>
              <h2 className="pc-display mt-2 text-3xl text-text sm:text-4xl">Wallet feel wrong?</h2>
              <p className="mt-1.5 max-w-xl text-sm leading-6 text-muted">Panic Button closes approvals before it moves anything, then sends tokens and ETH to a wallet you trust.</p>
            </div>
          </div>
          <Link href="/exit" className="inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-[var(--radius-ctl)] border border-danger/50 px-4 text-sm font-semibold text-text transition-colors hover:bg-danger/15 sm:self-center">
            Start an evacuation <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </section>

      {/* Proof */}
      <section id="proof" className="scroll-mt-20 border-b border-line bg-raised/40">
        <div className="pc-rail" aria-hidden />
        <div className="mx-auto max-w-6xl px-4 py-28 sm:px-6">
          <Eyebrow>Open books</Eyebrow>
          <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <h2 className="max-w-2xl pc-display text-5xl sm:text-6xl">Nothing here is a black box.</h2>
            <p className="max-w-sm text-sm leading-6 text-muted">The site runs on a public, read-only API you can call too. If a source is down, you get told, not a made-up answer.</p>
          </div>
          <div className="mt-12">
            <ProofBoard />
          </div>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            {[
              { k: `CLI morblet.mjs v${cliRelease.version}`, v: cliRelease.sha256, href: "/morblet.mjs" },
              // Once the store listing is live, the zip is a developer download in the docs, not a button here.
              { k: `Extension zip v${extRelease.version}`, v: extRelease.sha256, href: extensionStores.chrome ? "/docs#extension-dev" : extRelease.file },
            ].map((r) => (
              <div key={r.k} className="rounded-[var(--radius-card)] border border-line bg-bg p-4">
                <dt className="flex items-center justify-between text-sm text-muted">
                  {r.k}
                  <a href={r.href} {...(r.href.startsWith("/docs") ? {} : { download: true })} className="text-xs text-accent hover:text-accent-strong">
                    {r.href.startsWith("/docs") ? "For developers" : "Download"}
                  </a>
                </dt>
                <dd className="mt-2 break-all font-mono text-xs text-faint">SHA-256 {r.v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* New and coming soon */}
      <section id="next" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-28 sm:px-6">
        <Eyebrow>{LAUNCHES.every((l) => isLive(l.key)) ? "Just shipped" : "On the bench"}</Eyebrow>
        <h2 className="mt-3 max-w-3xl pc-display text-5xl sm:text-6xl">
          {LAUNCHES.every((l) => isLive(l.key)) ? "Four more tools, out now." : "Four more tools are finished and waiting for their turn."}
        </h2>
        <ul className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {LAUNCHES.map((l) => {
            const live = isLive(l.key);
            return (
              <li key={l.key} className="lg:col-span-3">
                <Link href={l.href} className={`group relative flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] border p-6 transition-colors ${live ? "border-line-strong bg-raised hover:border-accent/60" : "border-dashed border-line-strong hover:border-accent/50 hover:bg-raised/60"}`}>
                  <div className="pc-lattice pointer-events-none absolute -right-10 -top-10 size-40 opacity-0 transition-opacity duration-300 group-hover:opacity-40" aria-hidden />
                  <div className="flex items-center justify-between">
                    <span className="grid size-10 place-items-center rounded-[var(--radius-ctl)] border border-line-strong bg-surface-2">
                      <l.icon className="size-5 text-accent" aria-hidden />
                    </span>
                    <span className={`rounded-[2px] px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${live ? "bg-clear-bg text-clear" : "bg-accent/15 text-accent"}`}>{live ? "New" : "Soon"}</span>
                  </div>
                  <p className={`pc-display mt-5 text-text text-4xl`}>{l.name}</p>
                  <p className="mt-2 flex-1 text-sm leading-6 text-muted">{l.line}</p>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-accent group-hover:text-accent-strong">
                    {live ? "Open" : "Peek inside"} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="mt-6 text-sm text-faint">
          After that: {NEXT.map((n) => n.name).join(" · ")}.
        </p>
      </section>
      {/* Start */}
      <section id="start" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-28 sm:px-6">
        <div className="grid gap-10 border-t border-line pt-16 lg:grid-cols-[1.2fr_1fr] lg:items-center">
          <div>
            <Eyebrow>Your move</Eyebrow>
            <h2 className="pc-display mt-3 text-6xl sm:text-[80px]">Got a skill to install? Read it first.</h2>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/scan" className="inline-flex h-11 items-center gap-2 pc-bars rounded-[var(--radius-ctl)] bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-strong">
                Scan agent code <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link href="/docs" className="inline-flex h-11 items-center gap-2 rounded-[var(--radius-ctl)] border border-line-strong px-5 text-sm font-semibold text-text transition-colors hover:bg-surface">
                Open the manual
              </Link>
            </div>
          </div>
          <CliInstall example="scan ./my-skill" note="Everything happens on your computer; no file is uploaded." />
        </div>
      </section>
    </>
  );
}
