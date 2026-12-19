import type { Metadata } from "next";
import Link from "next/link";
import { Lock } from "lucide-react";
import { pageMetadata } from "@/lib/pages";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = pageMetadata("privacy");
export const dynamic = "force-static";

const UPDATED = "2026-12-18";

const SENT = [
  { what: "The origin of the page asking your wallet for something, such as https://example.org", where: "/api/link", why: "Compared with the open eth-phishing-detect list and the look-alike rules." },
  { what: "The 4-byte function selector of each call in the request", where: "/api/signatures", why: "Gives a name to calls the extension has no built-in decoder for, using the public 4byte database." },
  { what: "Transactions only: sender, chain, recipient, value and calldata", where: "/api/simulate", why: "A public RPC node replays it on the current chain state so you can see the outflow first." },
];

const NOT = [
  "Keys, seed phrases and passwords. The extension has no access to them and will never ask.",
  "Where you browse. A page only gets looked at when it talks to your wallet, and then just its origin leaves your device.",
  "What is on a page: text, form fields, cookies or anything you type.",
  "Who you are. No account, no email address and no analytics live in the extension.",
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <PageHeader
        eyebrowIcon={<Lock className="size-7 text-accent" aria-hidden />}
        title="Privacy"
        lead="Each thing the Morblet site and extension send out, who receives it and what stays behind. You never make an account, and nothing is sold."
      />
      <p className="font-mono text-xs text-faint">Updated {UPDATED}</p>

      <section className="mt-10">
        <h2 className="text-xl font-semibold tracking-tight">Browser extension</h2>
        <p className="mt-3 text-sm leading-6 text-muted">
          When a page asks your wallet to sign or send, the extension catches the request, examines it and shows you what it found, and only then lets your wallet see it. For that, it talks to
          the Morblet API on this site and nowhere else, and sends exactly this:
        </p>
        <div className="mt-5 overflow-x-auto rounded-[var(--radius-card)] border border-line">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-raised text-xs uppercase tracking-wider text-faint">
              <tr>
                <th className="px-4 py-3 font-medium">What</th>
                <th className="px-4 py-3 font-medium">Endpoint</th>
                <th className="px-4 py-3 font-medium">Why</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {SENT.map((r) => (
                <tr key={r.where} className="align-top">
                  <td className="px-4 py-3 text-text">{r.what}</td>
                  <td className="px-4 py-3 font-mono text-xs text-accent">{r.where}</td>
                  <td className="px-4 py-3 text-muted">{r.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="mt-8 font-semibold text-text">Stays with you</h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-muted">
          {NOT.map((n) => (
            <li key={n} className="flex gap-2.5">
              <span className="mt-2.5 size-1 shrink-0 rounded-[1px] bg-faint" aria-hidden />
              {n}
            </li>
          ))}
        </ul>
        <h3 className="mt-8 font-semibold text-text">Stored locally</h3>
        <p className="mt-3 text-sm leading-6 text-muted">
          Local storage holds a single switch, checks on or off. Session storage holds any request still waiting for you, and it is wiped the moment you pick Continue or Reject or close the
          window.
        </p>
        <h3 className="mt-8 font-semibold text-text">Permissions</h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-muted">
          <li>
            <span className="font-mono text-text">storage</span>: the on/off switch and pending requests.
          </li>
          <li>
            <span className="font-mono text-text">Content scripts on http and https pages</span>: any site can ask your wallet for something, so the script has to sit on all of them. It listens for
            wallet methods and ignores everything else.
          </li>
          <li>
            <span className="font-mono text-text">Access to this site&apos;s API</span>: for the three endpoints in the table.
          </li>
        </ul>
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-semibold tracking-tight">Site and command line</h2>
        <p className="mt-3 text-sm leading-6 text-muted">
          A folder scanned on the site, and anything pasted into Safe Verifier or Sign Translator, never leaves the tab. An address, link or transaction you look up goes to our server only so it can
          fetch public chain data, the phishing list or function names. The CLI and Warden live on your computer: Warden stores its encrypted key under <span className="font-mono">~/.morblet</span> and
          speaks only to RPC nodes you choose.
        </p>
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-semibold tracking-tight">What we keep</h2>
        <p className="mt-3 text-sm leading-6 text-muted">
          There is no Morblet database of the requests, addresses or sites people look up. Our host, Vercel, holds ordinary request logs such as API call URLs for a short time so the service can run.
          Nobody buys this data and no ad uses it; the public services listed here see only the piece one check needs.
        </p>
      </section>

      <section className="mt-12">
        <h2 className="text-xl font-semibold tracking-tight">Anything else</h2>
        <p className="mt-3 text-sm leading-6 text-muted">
          The <Link href="/docs" className="text-accent hover:text-accent-strong">manual</Link> explains every check in detail. Whenever this page changes, the date up top changes with it.
        </p>
      </section>
    </div>
  );
}
