"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

const STEPS = [
  {
    kicker: "Bait",
    title: "A page that looks exactly right.",
    text: "It arrives as a reply to a real post, a paid search ad or an airdrop DM, on a domain that is brand new or a letter away from the real one. Link Check and the extension test it against a public phishing list and near-copy rules while your wallet is still disconnected.",
    tool: { name: "Link Check", href: "/link" },
    panel: [
      ["Domain", "A letter off, or freshly made"],
      ["Measured against", "The real brand domains"],
      ["Bait words", "claim, airdrop, migrate"],
    ],
  },
  {
    kicker: "Ask",
    title: "One harmless-looking signature.",
    text: "It is rarely a plain transfer. It is an approval, a Permit2 message or a batch, and the wallet shows it as hex. Sign Translator and the extension rewrite it as a sentence naming who could move which tokens, and how many.",
    tool: { name: "Sign Translator", href: "/decode" },
    panel: [
      ["Method", "eth_signTypedData_v4"],
      ["Type", "Permit2 PermitSingle"],
      ["Amount", "Unlimited"],
    ],
  },
  {
    kicker: "Dry run",
    title: "Play it out before it counts.",
    text: "Morblet replays the transaction on the current chain state with eth_simulateV1. Anything that would leave, token, NFT or ETH, shows up, along with any approval it hands out, while nothing is signed yet.",
    tool: { name: "Browser extension", href: "/extension" },
    panel: [
      ["Against", "The chain as it stands"],
      ["Reveals", "Outflows and new approvals"],
      ["Signs", "Nothing"],
    ],
  },
  {
    kicker: "Aftermath",
    title: "Shut the doors left open.",
    text: "An approval keeps working long after the site that asked for it is gone. Wallet Health finds and rates each one and closes it from your own wallet; Panic Button handles the worst case, approvals first, funds second.",
    tool: { name: "Wallet Health", href: "/wallet" },
    panel: [
      ["Covers", "Five chains"],
      ["Closing", "From your own wallet"],
      ["Sequence", "Approvals, then money"],
    ],
  },
] as const;

/** Pinned scroll story: the left panel stays while four steps scroll past, with a live step index. */
export function DrainStory() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((r) => r && io.observe(r));
    return () => io.disconnect();
  }, []);

  const s = STEPS[active]!;

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_1fr] lg:gap-16">
      <div className="hidden lg:block">
        <div className="sticky top-28">
          <ol className="flex gap-2" aria-label="Drain beats">
            {STEPS.map((x, i) => (
              <li key={x.kicker} className="flex-1">
                <span className={`block h-0.5 transition-colors duration-500 ${i <= active ? "bg-accent" : "bg-line-strong"}`} />
                <span className={`mt-2 block font-mono text-[11px] uppercase tracking-wider ${i === active ? "text-accent" : "text-faint"}`}>
                  0{i + 1} {x.kicker}
                </span>
              </li>
            ))}
          </ol>
          <div key={active} className="hf-rise mt-10">
            <p className="pc-display text-[144px] leading-none text-line-strong tabular" aria-hidden>
              0{active + 1}
            </p>
            <div className="mt-6 overflow-hidden rounded-[var(--radius-card)] border border-line-strong bg-bg">
              <div className="border-b border-line bg-raised px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{s.tool.name}</div>
              <dl className="divide-y divide-line">
                {s.panel.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                    <dt className="text-muted">{k}</dt>
                    <dd className="font-mono text-text">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <p className="mt-3 text-xs text-faint">What Morblet watches for at this beat.</p>
          </div>
        </div>
      </div>

      <div>
        {STEPS.map((x, i) => (
          <div
            key={x.kicker}
            ref={(el) => {
              refs.current[i] = el;
            }}
            data-i={i}
            className="flex min-h-[70vh] flex-col justify-center border-l border-line py-10 pl-6 first:pt-0 lg:pl-10"
          >
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-accent">
              0{i + 1} · {x.kicker}
            </p>
            <h3 className="pc-display mt-4 text-4xl text-text sm:text-5xl">{x.title}</h3>
            <p className="mt-4 max-w-md leading-7 text-muted">{x.text}</p>
            <Link href={x.tool.href} className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:text-accent-strong">
              Open {x.tool.name} <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}
