import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, Download, Globe, PanelTop, ScanEye, FlaskConical, Store } from "lucide-react";
import { pageMetadata } from "@/lib/pages";
import { PageHeader } from "@/components/ui";
import release from "@/lib/extension-release.json";
import { extensionStores } from "@/lib/config";
import { StepList, UNPACKED_STEPS } from "@/components/ExtensionDev";

export const metadata: Metadata = pageMetadata("extension");

const STEPS = [
  { title: "A page wants a signature", line: "Transaction, permit, batch or plain message, Morblet catches it on the way to your wallet." },
  { title: "Morblet takes a look", line: "It looks the site up on phishing lists and near-copy rules, writes the request as a sentence and dry-runs it on the real chain." },
  { title: "Your call", line: "Continue hands it to your wallet, where you confirm as always. Reject tells the site no, the standard way." },
];

const CHECKS = [
  { icon: Globe, title: "The site", line: "Listed phishing domains, near copies of real brands and sign-in messages written for another site." },
  { icon: ScanEye, title: "The request", line: "Token and NFT approvals, permits, Permit2, batches, EIP-7702 delegations and blind hashes, each as a sentence." },
  { icon: FlaskConical, title: "What leaves your wallet", line: "A dry run on the current chain lists tokens, NFTs and ETH moving either way, plus approvals handed out." },
];

const LIMITS = [
  "Only this browser is covered; phone wallets, WalletConnect on a phone and hardware wallet apps are out of its sight.",
  "Pages that skip the standard provider and reach a wallet some other way slip past it.",
  "A dry run reflects the chain right now, and a contract may act differently by the time the block lands.",
  "Dry runs cover Ethereum, Base, Arbitrum, OP and Robinhood Chain; elsewhere the site lookup and the sentence still work.",
];

const STORE_INSTALL = [
  "Go to the Chrome Web Store page and press Add to Chrome; Brave and Edge install from it too.",
  "Pin Morblet next to the address bar; its popup can switch it off.",
  "Carry on as normal. Each request stops at Morblet first.",
];

export default function ExtensionPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader
        eyebrowIcon={<PanelTop className="size-7 text-accent" aria-hidden />}
        title="Browser extension"
        lead="Drains live in the moment between a click and Confirm. The extension takes that moment over, so every request gets a look even when you are in a hurry."
      />

      <ol className="grid gap-4 sm:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="rounded-[var(--radius-card)] border border-line bg-raised p-5">
            <span className="font-mono text-sm text-accent">0{i + 1}</span>
            <p className="mt-2 font-semibold text-text">{s.title}</p>
            <p className="mt-1 text-sm leading-6 text-muted">{s.line}</p>
          </li>
        ))}
      </ol>

      <div className="mt-12 grid gap-10 lg:grid-cols-[1.1fr_1fr]">
        <section>
          <h2 className="text-xl font-semibold tracking-tight">Under the lens</h2>
          <ul className="mt-5 space-y-4">
            {CHECKS.map((c) => (
              <li key={c.title} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-ctl)] border border-line bg-surface-2">
                  <c.icon className="size-5 text-accent" aria-hidden />
                </span>
                <div>
                  <p className="font-semibold text-text">{c.title}</p>
                  <p className="mt-0.5 text-sm leading-6 text-muted">{c.line}</p>
                </div>
              </li>
            ))}
          </ul>

          <h2 className="mt-12 text-xl font-semibold tracking-tight">Blind spots</h2>
          <ul className="mt-4 space-y-2.5 text-sm leading-6 text-muted">
            {LIMITS.map((l) => (
              <li key={l} className="flex gap-2.5">
                <span className="mt-2.5 size-1 shrink-0 rounded-[1px] bg-faint" aria-hidden />
                {l}
              </li>
            ))}
          </ul>

          <h2 className="mt-12 text-xl font-semibold tracking-tight">Privacy</h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            It cannot reach your keys and cannot sign. The Morblet API receives the page origin and the request, keeps neither, and asks you for no account. Only wallet requests on web pages get read. <Link href="/privacy" className="text-accent hover:text-accent-strong">The full privacy page</Link>.
          </p>
        </section>

        <aside className="h-fit rounded-[var(--radius-card)] border border-line bg-raised p-6 lg:sticky lg:top-24">
          {extensionStores.chrome ? (
            <>
              <p className="font-semibold text-text">For Chrome, Brave and Edge</p>
              <a
                href={extensionStores.chrome}
                target="_blank"
                rel="noreferrer noopener"
                className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 pc-bars rounded-[var(--radius-ctl)] bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-strong"
              >
                <Store className="size-4" aria-hidden />
                Add to Chrome · Chrome Web Store
              </a>
              {extensionStores.edge && (
                <a
                  href={extensionStores.edge}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="mt-2.5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-ctl)] border border-line-strong px-5 text-sm font-semibold text-text transition-colors hover:bg-surface"
                >
                  Get it for Edge · Edge Add-ons
                </a>
              )}
              <StepList steps={STORE_INSTALL} />
              <Link href="/docs#extension-dev" className="mt-6 block border-t border-line pt-4 text-sm text-muted hover:text-text">
                Developer? The unpacked build lives in the manual
              </Link>
            </>
          ) : (
            <>
              <p className="font-semibold text-text">For Chrome, Brave and Edge</p>
              <a
                href={release.file}
                download
                className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 pc-bars rounded-[var(--radius-ctl)] bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-strong"
              >
                <Download className="size-4" aria-hidden />
                Download v{release.version} · {Math.round(release.bytes / 1024)} KB
              </a>
              <StepList steps={UNPACKED_STEPS} />
              <p className="mt-5 break-all text-xs text-faint">
                SHA-256 <span className="font-mono">{release.sha256}</span>
              </p>
            </>
          )}
          <p className="mt-4 flex gap-2 text-xs leading-5 text-faint">
            <Check className="mt-0.5 size-3.5 shrink-0 text-clear" aria-hidden />
            Pairs with any browser wallet on the standard provider, window.ethereum or EIP-6963.
          </p>
          <Link href="/privacy" className="mt-3 block text-xs text-faint hover:text-text">
            What the extension sends
          </Link>
          <Link href="/decode" className="mt-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
            Rather not install? Use Sign Translator <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </aside>
      </div>
    </div>
  );
}
