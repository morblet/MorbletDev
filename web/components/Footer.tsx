import Link from "next/link";
import { chainByKey, explorerAddress } from "@morblet/core";
import { platformToken, site } from "@/lib/config";
import { TOOLS } from "@/lib/tools";
import { Wordmark } from "./Logo";
import { GitHubLogo } from "./GitHubLogo";
import { XLogo } from "./XLogo";

export function Footer() {
  const token = platformToken();
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.2fr_2fr]">
        <div>
          <Wordmark />
          <p className="mt-3 max-w-xs text-sm text-muted">{site.tagline}</p>
          <p className="mt-4 max-w-xs text-sm text-faint">Morblet reads; your wallet signs. No key or coin ever sits on our servers.</p>
          {site.xUrl && (
            <a href={site.xUrl} target="_blank" rel="noreferrer noopener" className="mt-5 inline-flex items-center gap-2 text-sm text-muted hover:text-text">
              <XLogo className="size-3.5" /> Follow on X @{site.xHandle}
            </a>
          )}
          {site.githubUrl && (
            <a href={site.githubUrl} target="_blank" rel="noreferrer noopener" className="mt-3 flex w-fit items-center gap-2 text-sm text-muted hover:text-text">
              <GitHubLogo className="size-3.5" /> Read the source on GitHub
            </a>
          )}
        </div>
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
          {(["Agent code", "Signing", "Cleanup"] as const).map((g) => (
            <div key={g}>
              <p className="text-xs font-semibold uppercase tracking-wider text-faint">{g}</p>
              <ul className="mt-3 space-y-2">
                {TOOLS.filter((t) => t.group === g).map((t) => (
                  <li key={t.href}>
                    <Link href={t.href} className="text-sm text-muted hover:text-text">
                      {t.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-faint">More</p>
            <ul className="mt-3 space-y-2">
              <li>
                <Link href="/docs" className="text-sm text-muted hover:text-text">
                  Docs
                </Link>
              </li>
              <li>
                <Link href="/docs#data" className="text-sm text-muted hover:text-text">
                  Data sources
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="text-sm text-muted hover:text-text">
                  Privacy
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>
      {token && (
        <div className="mx-auto max-w-6xl px-4 pb-6 sm:px-6">
          <p className="text-xs text-faint">
            {token.name} {token.ticker && `(${token.ticker})`}:{" "}
            {token.contracts.map((c, i) => {
              const chain = chainByKey(c.chain);
              return (
                <span key={c.chain}>
                  {i > 0 && " · "}
                  {chain ? (
                    <a className="font-mono hover:text-text" href={explorerAddress(chain, c.address)} target="_blank" rel="noreferrer noopener">
                      {chain.short} {c.address}
                    </a>
                  ) : null}
                </span>
              );
            })}
          </p>
        </div>
      )}
      <div className="border-t border-line">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-faint sm:px-6">© {new Date().getFullYear()} Morblet</p>
      </div>
    </footer>
  );
}
