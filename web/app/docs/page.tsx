import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, BookText, Database, EyeOff, FlaskConical, PanelTop, Globe, KeyRound, Laptop, Monitor, Server, ShieldAlert, Signature, UserX } from "lucide-react";
import { CHAINS, SCAN_CHECKS } from "@morblet/core";
import { pageMetadata } from "@/lib/pages";
import { TOOLS, type Tool } from "@/lib/tools";
import { ChainLogo } from "@/components/ChainLogo";
import { DocsChips, DocsSidebar, type DocsNavGroup } from "@/components/DocsNav";
import { ExtensionDevInstall } from "@/components/ExtensionDev";
import { extensionStores } from "@/lib/config";
import { live } from "@/lib/launch";

export const metadata: Metadata = pageMetadata("docs");

type Where = "browser" | "server" | "machine" | "wallet";

const WHERE: Record<Where, { icon: typeof Monitor; text: string }> = {
  browser: { icon: Monitor, text: "Inside this tab" },
  server: { icon: Server, text: "Public data via our server" },
  machine: { icon: Laptop, text: "On your computer" },
  wallet: { icon: Signature, text: "You sign each step" },
};

interface Doc {
  where: Where[];
  steps: { title: string; text: string }[];
  limits: string[];
}

const DOCS: Record<string, Doc> = {
  "/scan": {
    where: ["browser", "server"],
    steps: [
      {
        title: "Goes through every text file",
        text: "Its rules are written for agent tooling: reaching for keys or seeds, sending data out, prompts hidden from the user, invisible Unicode, encoded blobs, remote code, install hooks and MCP launchers with no pinned version.",
      },
      {
        title: "Reads agent files as orders",
        text: "SKILL.md, AGENTS.md, CLAUDE.md and .cursorrules speak to the agent directly, so a line like “don’t tell the user” is flagged there and ignored in an ordinary README.",
      },
      { title: "Cares where the code sits", text: "A hit inside a test folder is marked one level lower, unless it is plainly malware." },
      { title: "Leaves local files local", text: "A folder or pasted text is scanned inside the tab. A GitHub link is fetched and scanned by our server and thrown away afterwards." },
    ],
    limits: ["No rule set can prove code is safe, so open and read whatever gets flagged.", "Compiled binaries are opaque to it; they show up in the list so you know they exist.", "On the site a scan ends at 4,000 files or 40 MB. Whatever is skipped, including files above 5 MB and dependency folders, appears as unchecked."],
  },
  "/warden": {
    where: ["machine"],
    steps: [
      { title: "The key stays with Warden", text: "A local MCP server holds the wallet, encrypted with scrypt and AES-256-GCM. Agents call tools and never touch the key." },
      { title: "Each request is judged", text: "Warden decodes the request and holds it against your policy to send, park or reject it. Sends get a dry run first, each step in a batch is read, and the day's spend is reserved before any signature." },
      { title: "You have the last word", text: "A parked request sits until you type approve or reject in your own terminal, and approval runs the policy once more." },
    ],
    limits: ["An agent with a free shell in your home folder can still open local files, so sandbox it.", "Budgets apply to the native coin. Token moves wait for you unless both contract and recipient are on your list."],
  },
  "/decode": {
    where: ["browser", "server"],
    steps: [
      { title: "Works out what it got", text: "Calldata, a transaction carrying an authorization list, EIP-712 typed data, a text message or a bare 32-byte hash." },
      { title: "Focuses on what moves money", text: "Covers approvals, transfers, Permit, Permit2, Seaport listings, multicalls, Safe batches and upgrades, and calls out unlimited amounts, missing expiry dates, listings priced at zero and blind hashes." },
      { title: "Puts names on mystery calls", text: "A selector it does not know is looked up in the public Sourcify signature database, and the result is labelled as coming from there rather than from verified source." },
      { title: "Dry-runs transactions", text: "Add your wallet address and the transaction is replayed on the live chain with eth_simulateV1, listing each token, NFT and ETH movement and approval that touches you. Nothing gets signed or sent." },
    ],
    limits: ["A dry run reflects the chain at this moment; a contract that checks the block, the clock or the caller can act differently once mined.", "Permits, orders and messages are signatures, so they get read rather than replayed."],
  },
  "/link": {
    where: ["server"],
    steps: [
      { title: "Looks it up on the phishing list", text: "The domain goes against the open eth-phishing-detect list, which is pulled again every hour." },
      { title: "Hunts for near copies", text: "Misspellings of big crypto domains, brand names tucked into other domains, punycode, hidden usernames, bare IP addresses, link shorteners and the domain endings drainers like." },
    ],
    limits: ["A phishing site set up an hour ago may be on no list yet; the near-copy rules catch a good share of those but not every one."],
  },
  "/safe": {
    where: ["browser"],
    steps: [
      { title: "Does the hashing locally", text: "Domain hash, message hash and Safe transaction hash, worked out on your device for Safe 1.0 through 1.4.1." },
      { title: "Explains the call", text: "MultiSend batches included. Delegatecalls to anything other than the official MultiSend contracts get a warning, and so do owner, threshold, module, guard and fallback changes." },
    ],
    limits: ["The comparison only helps if your hardware wallet displays the hash. Type each field exactly as the Safe app shows it."],
  },
  "/wallet": {
    where: ["server", "wallet"],
    steps: [
      { title: "Collects every approval", text: "Goes through the wallet's outgoing transactions for approve, setApprovalForAll and Permit2, batches included." },
      { title: "Checks which are still live", text: "Each allowance is read on-chain as it stands today, and any EIP-7702 delegation comes from the account's code." },
      { title: "Sizes up who holds it", text: "A personal wallet or a contract without published source is marked danger; an unlimited approval to an unknown contract is marked review." },
      { title: "Closes it from your wallet", text: "A revoke is an ordinary transaction that you sign." },
    ],
    limits: ["An approval granted by a Permit someone else submitted only appears if Permit2 or your history also records it.", "It reads up to the most recent 1,000 transactions on each chain."],
  },
  "/address": {
    where: ["server"],
    steps: [
      { title: "Learns your real contacts", text: "Builds a list of the addresses this wallet has actually paid." },
      { title: "Spots the impostors", text: "Searches incoming transfers for addresses sharing the opening and closing characters with those contacts, which is exactly how poisoning works." },
    ],
    limits: ["Its memory is limited to addresses paid from this wallet on this chain."],
  },
  "/exit": {
    where: ["server", "wallet"],
    steps: [
      { title: "Approvals go first", text: "Every open approval is closed before a single token moves, so nothing can be pulled halfway through." },
      { title: "Then the tokens", text: "Each token leaves in full, and its balance is read again just before the send." },
      { title: "ETH goes last", text: "What is left in ETH moves at the end, because it has been paying gas for every step before." },
    ],
    limits: ["NFTs stay put; only their approvals get closed.", "Someone holding your key and watching the wallet can race you, so begin with the riskiest approvals."],
  },
};

const PRINCIPLES = [
  { icon: UserX, title: "No sign-up", text: "Use any tool without an account, and pay nothing." },
  { icon: KeyRound, title: "Hands off your keys", text: "Whatever moves money gets signed by you, in your wallet." },
  { icon: ShieldAlert, title: "Honest failures", text: "When a source is down, you see that, not invented numbers." },
];

const SOURCES = [
  { icon: Database, title: "Chain state", text: "Allowances, balances, code and Safe settings, fetched live from public RPCs behind a read-only proxy." },
  { icon: BookText, title: "Transaction history", text: "The Blockscout explorer for each chain, or Etherscan if a key is set." },
  { icon: Globe, title: "Phishing domains", text: "The open eth-phishing-detect list, pulled again every hour." },
  { icon: FlaskConical, title: "Simulations", text: "eth_simulateV1 on each chain's public RPC, using real balances and changing nothing." },
  { icon: Signature, title: "Function names", text: "The public Sourcify signature database." },
  { icon: KeyRound, title: "Known contracts", text: "Routers, Permit2, Seaport, Safe and smart-account delegates, named from their official deployments." },
];

const GROUPS: Tool["group"][] = ["Agent code", "Signing", "Cleanup"];

/** How the post-launch tools work. Shown only for tools whose flag is on. */
const LAUNCH_DOCS: Record<string, Doc> = {
  "/score": {
    where: ["server"],
    steps: [
      { title: "Uses the Wallet Health and Poison Guard data", text: "Open approvals from the wallet's own transactions with live allowance reads, its EIP-7702 code, and token transfer history to catch look-alikes." },
      { title: "Starts at 100 and subtracts", text: "Points go for approvals held by personal wallets or unverified contracts, unlimited approvals to unknown contracts, approvals over a year old, unknown smart-account code and look-alikes, each capped per kind. One danger finding holds the grade at D or below. The weights sit in the project's DECISIONS file." },
      { title: "Ties every lost point to a fix", text: "Close it in Wallet Health, inspect the look-alikes in Poison Guard or evacuate with Panic Button." },
    ],
    limits: ["The grade can only be as full as the history it read; a partial read is labelled and the true grade may sit lower.", "Off-chain permits you already signed stay invisible until someone uses them."],
  },
  "/autopsy": {
    where: ["server"],
    steps: [
      { title: "Lists what left", text: "Token transfers out of the wallet in transactions it never signed, pulled through an allowance or permit, plus transfers it did sign around the same moment, which points to a stolen key." },
      { title: "Finds the entry point", text: "Each draining transaction is decoded to reveal the permit or Permit2 signature inside it, or the earlier approval whose spender sent it." },
      { title: "Chases the money", text: "Follows the biggest receivers onward, then their biggest destinations, to the collecting address. Losses use today's DefiLlama price when there is one." },
    ],
    limits: ["Busy wallets are read from their latest 1,000 transactions and transfers.", "NFTs and tokens with no price get counted but not valued.", "Money sent into a bridge or mixer is tracked only up to that contract."],
  },
  "/protect": {
    where: ["server"],
    steps: [
      { title: "The wallet talks to Protect", text: "Read calls pass straight to the chain's public RPCs. A signed transaction (eth_sendRawTransaction) gets parsed and its sender recovered." },
      { title: "Screens before forwarding", text: "The call is decoded and simulated with eth_simulateV1, and each address in it goes against the ScamSniffer scam list. Warden's danger rules also apply: approvals to personal wallets, unknown EIP-7702 code and hidden batch steps." },
      { title: "Bounces or passes", text: "A dangerous transaction comes back as JSON-RPC error -32003 carrying the reason for your wallet to display. The rest reach the chain untouched." },
    ],
    limits: ["Off-chain signatures never travel through an RPC; the extension covers those.", "When the dry run cannot run, only the static rules apply.", "To push through something Protect turned down, point the network back at its normal RPC."],
  },
  "/watch": {
    where: ["server"],
    steps: [
      { title: "An open list in the config", text: "Well-known MCP servers and agent skills, each run through the same Skill Scan engine as the scan page and the CLI." },
      { title: "Back through the scanner daily", text: "A daily job picks the oldest few entries, rescans them and keeps the newest and previous results; opening a stale entry triggers a rescan too." },
      { title: "A badge that follows along", text: "Every entry has a badge at /badge/<id>.svg. It goes red when the result slips: a harsher verdict, more danger findings or a new kind of danger." },
    ],
    limits: ["Findings need a human reader; one in docs or tests is often harmless.", "Huge repositories are better scanned folder by folder or with the CLI."],
  },
};

const NAV: DocsNavGroup[] = [
  ...GROUPS.map((g) => ({ label: g, items: TOOLS.filter((t) => t.group === g).map((t) => ({ id: t.href.slice(1), name: t.name, short: t.name })) })),
  ...(live().length ? [{ label: "Just shipped", items: live().map((l) => ({ id: l.href.slice(1), name: l.name, short: l.name })) }] : []),
  {
    label: "Background",
    items: [
      { id: "extension", name: "Browser extension", short: "Extension" },
      { id: "data", name: "Data sources", short: "Data" },
      { id: "chains", name: "Chains", short: "Chains" },
      { id: "privacy", name: "Privacy", short: "Privacy" },
    ],
  },
];

function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <div className="mb-4 mt-14 flex items-center gap-3 first:mt-0">
      <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{children}</span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

function ToolDoc({ tool, doc }: { tool: Tool; doc: Doc }) {
  return (
    <section id={tool.href.slice(1)} className="scroll-mt-32 rounded-[var(--radius-card)] border border-line bg-raised lg:scroll-mt-24">
      <header className="flex flex-col gap-4 border-b border-line p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="flex gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-ctl)] border border-accent/25 bg-accent/10">
            <tool.icon className="size-5 text-accent" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-xl font-semibold">{tool.name}</h2>
            <p className="mt-1 text-sm leading-6 text-muted">{tool.line}</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {doc.where.map((w) => {
                const W = WHERE[w];
                return (
                  <li key={w} className="inline-flex items-center gap-1.5 rounded-[1px] border border-line bg-surface px-2.5 py-1 text-xs text-muted">
                    <W.icon className="size-3.5 text-faint" aria-hidden />
                    {W.text}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <Link
          href={tool.href}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-[var(--radius-ctl)] border border-line-strong px-3.5 text-sm font-medium text-text transition-colors hover:border-accent/60 hover:bg-accent/10"
        >
          Open {tool.name}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </header>

      <div className="p-5 sm:p-6">
        <h3 className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Step by step</h3>
        <ol className="mt-4 space-y-5">
          {doc.steps.map((s, i) => (
            <li key={s.title} className="relative flex gap-4">
              {i < doc.steps.length - 1 && <span className="absolute left-[13px] top-8 bottom-[-14px] w-px bg-line" aria-hidden />}
              <span className="relative grid size-7 shrink-0 place-items-center rounded-[1px] border border-line-strong bg-surface font-mono text-xs text-accent">{i + 1}</span>
              <div className="min-w-0 pt-0.5">
                <p className="text-[15px] font-medium text-text">{s.title}</p>
                <p className="mt-1 text-[15px] leading-7 text-muted">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-6 rounded-[var(--radius-ctl)] border border-line bg-surface p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-text">
            <EyeOff className="size-4 text-faint" aria-hidden />
            Blind spots
          </p>
          <ul className="mt-2.5 space-y-1.5 text-sm leading-6 text-muted">
            {doc.limits.map((l) => (
              <li key={l} className="flex gap-2.5">
                <span className="mt-[9px] size-1 shrink-0 rounded-[1px] bg-faint" aria-hidden />
                {l}
              </li>
            ))}
          </ul>
        </div>

        {tool.href === "/scan" && (
          <details className="group mt-4 rounded-[var(--radius-ctl)] border border-line">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm text-muted hover:text-text [&::-webkit-details-marker]:hidden">
              <span>
                All <span className="font-mono text-accent">{SCAN_CHECKS.length}</span> checks
              </span>
              <ArrowRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />
            </summary>
            <ul className="grid gap-x-6 gap-y-1.5 border-t border-line px-4 py-3 text-sm text-muted sm:grid-cols-2">
              {SCAN_CHECKS.map((c) => (
                <li key={c.id} className="flex gap-2.5">
                  <span className="mt-[9px] size-1 shrink-0 rounded-[1px] bg-accent/70" aria-hidden />
                  {c.title}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
      <DocsChips groups={NAV} />

      <div className="grid gap-12 pt-10 lg:grid-cols-[210px_minmax(0,1fr)] lg:pt-14">
        <aside className="hidden lg:block">
          <DocsSidebar groups={NAV} />
        </aside>

        <article className="min-w-0 max-w-3xl">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-accent">Manual</p>
          <h1 className="pc-display mt-3 text-[44px] sm:text-[60px]">Inside Morblet</h1>
          <p className="mt-4 max-w-2xl text-[17px] leading-8 text-muted">
            Which data each tool reads, where the work happens and where its view stops. Every result names what was covered.
          </p>

          <ul className="mt-8 grid gap-3 sm:grid-cols-3">
            {PRINCIPLES.map((p) => (
              <li key={p.title} className="rounded-[var(--radius-card)] border border-line bg-raised p-4">
                <p.icon className="size-5 text-accent" aria-hidden />
                <p className="mt-3 text-sm font-semibold text-text">{p.title}</p>
                <p className="mt-1 text-sm leading-6 text-muted">{p.text}</p>
              </li>
            ))}
          </ul>

          <div className="mt-14">
            {GROUPS.map((g) => (
              <div key={g}>
                <GroupLabel>{g}</GroupLabel>
                <div className="space-y-5">
                  {TOOLS.filter((t) => t.group === g).map((t) => {
                    const d = DOCS[t.href];
                    return d ? <ToolDoc key={t.href} tool={t} doc={d} /> : null;
                  })}
                </div>
              </div>
            ))}

            {live().length > 0 && (
              <div>
                <GroupLabel>Just shipped</GroupLabel>
                <div className="space-y-5">
                  {live().map((l) => (
                    <ToolDoc key={l.href} tool={{ href: l.href, name: l.name, short: l.name, line: l.line, blurb: l.blurb, icon: l.icon, group: "Cleanup" }} doc={LAUNCH_DOCS[l.href]!} />
                  ))}
                </div>
              </div>
            )}

            <GroupLabel>Background</GroupLabel>

            <section id="extension" className="scroll-mt-32 rounded-[var(--radius-card)] border border-line bg-raised p-5 lg:scroll-mt-24">
              <div className="flex items-start gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-ctl)] border border-line bg-surface-2">
                  <PanelTop className="size-5 text-accent" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 className="text-xl font-semibold">Browser extension</h2>
                  <p className="mt-1.5 text-sm leading-6 text-muted">
                    Sits around the wallet provider on every page. A sign or send request is paused while a Morblet window looks up the site with Link Check, writes the request out with Sign Translator and runs a simulation. Continue forwards the very request you saw to your wallet; Reject, or closing the window, gives the site the usual 4001 rejection.
                  </p>
                  <p className="mt-2 text-sm leading-6 text-faint">Wallets beyond this browser, such as a phone or WalletConnect, are out of reach, as are pages that bypass the standard provider. Your wallet still asks you to confirm as usual.</p>
                  <Link href="/extension" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-accent-strong">
                    Install the extension <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                  <div id="extension-dev" className="mt-6 scroll-mt-32 border-t border-line pt-5 lg:scroll-mt-24">
                    <h3 className="font-semibold text-text">Developer build</h3>
                    <p className="mt-1.5 text-sm leading-6 text-muted">
                      {extensionStores.chrome
                        ? "Identical to the store version, offered as a zip here so you can read the code or run it in developer mode."
                        : "The latest build as a zip, for developer mode. Its checksum is the one printed below."}
                    </p>
                    <div className="mt-4">
                      <ExtensionDevInstall />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section id="data" className="mt-12 scroll-mt-32 lg:scroll-mt-24">
              <h2 className="text-xl font-semibold">Data sources</h2>
              <p className="mt-1 text-sm text-muted">Each figure on this site traces back to one of these.</p>
              <ul className="mt-5 grid gap-3 sm:grid-cols-2">
                {SOURCES.map((s) => (
                  <li key={s.title} className="flex gap-3.5 rounded-[var(--radius-card)] border border-line bg-raised p-4">
                    <span className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-ctl)] bg-surface-2">
                      <s.icon className="size-4 text-accent" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text">{s.title}</p>
                      <p className="mt-1 text-sm leading-6 text-muted">{s.text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section id="chains" className="mt-12 scroll-mt-32 lg:scroll-mt-24">
              <h2 className="text-xl font-semibold">Chains</h2>
              <p className="mt-1 text-sm text-muted">All {CHAINS.length} are covered by the wallet tools. Explorer links open separately.</p>
              <div className="mt-5 overflow-hidden rounded-[var(--radius-card)] border border-line">
                <table className="w-full text-left text-sm">
                  <thead className="bg-raised text-faint">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Chain</th>
                      <th className="px-4 py-2.5 font-medium">Chain id</th>
                      <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Explorer</th>
                    </tr>
                  </thead>
                  <tbody className="text-muted">
                    {CHAINS.map((c) => (
                      <tr key={c.id} className="border-t border-line">
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-2.5 text-text">
                            <ChainLogo chainId={c.id} size={20} />
                            {c.name}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono">{c.id}</td>
                        <td className="hidden px-4 py-3 sm:table-cell">
                          <a href={c.explorer} target="_blank" rel="noreferrer noopener" className="text-muted underline decoration-line-strong underline-offset-4 hover:text-text hover:decoration-accent">
                            {c.explorer.replace(/^https:\/\//, "")}
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section id="privacy" className="mt-12 scroll-mt-32 lg:scroll-mt-24">
              <h2 className="text-xl font-semibold">Privacy</h2>
              <p className="mt-1 text-sm text-muted">Nothing to sign up for, nothing tracking you.</p>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <div className="rounded-[var(--radius-card)] border border-clear/30 bg-clear-bg p-4">
                  <p className="text-sm font-semibold text-clear">Never leaves the tab</p>
                  <p className="mt-1.5 text-sm leading-6 text-muted">Scanned folders and anything pasted into Safe Verifier or Sign Translator, unless you add a wallet to run a simulation.</p>
                </div>
                <div className="rounded-[var(--radius-card)] border border-line bg-raised p-4">
                  <p className="text-sm font-semibold text-text">Read once, forgotten</p>
                  <p className="mt-1.5 text-sm leading-6 text-muted">Addresses, links, simulated transactions and extension requests touch the server only long enough to fetch public data, and none of it is saved.</p>
                </div>
                <div className="rounded-[var(--radius-card)] border border-line bg-raised p-4">
                  <p className="text-sm font-semibold text-text">Off limits</p>
                  <p className="mt-1.5 text-sm leading-6 text-muted">Morblet has no use for your seed phrase, keys, email or a password, and never asks.</p>
                </div>
              </div>
            </section>
          </div>
        </article>
      </div>
    </div>
  );
}
