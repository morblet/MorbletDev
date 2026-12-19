import project from "../../project.config.json";

type ChainKey = keyof typeof project.platformToken.contracts;

export const site = {
  name: project.name,
  tagline: project.tagline,
  description: project.description,
  url: process.env.NEXT_PUBLIC_SITE_URL || project.siteUrl,
  /** X account handle without "@". Empty hides every X button until the account exists. */
  xHandle: xHandleFrom(process.env.NEXT_PUBLIC_X_HANDLE || project.xHandle),
  get xUrl(): string | null {
    return this.xHandle ? `https://x.com/${this.xHandle}` : null;
  },
  /** Public source repository. Empty or anything that is not a github.com owner/repo URL hides the link. */
  githubUrl: githubUrlFrom(process.env.NEXT_PUBLIC_GITHUB_URL || project.github),
};

/** Accepts https://github.com/owner or https://github.com/owner/repo; returns the clean URL or null. */
export function githubUrlFrom(raw: string | undefined): string | null {
  const m = /^https:\/\/(www\.)?github\.com\/([A-Za-z0-9-]{1,39})(\/[A-Za-z0-9._-]{1,100})?\/?$/.exec((raw ?? "").trim());
  return m ? `https://github.com/${m[2]}${m[3] ?? ""}` : null;
}

/** Accepts "name", "@name" or a full x.com / twitter.com URL; returns the bare handle or "". */
export function xHandleFrom(raw: string | undefined): string {
  const v = (raw ?? "").trim().replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(v) ? v : "";
}

/** Platform token shows only when its name and a contract address are set. */
export function platformToken(): { name: string; ticker: string; contracts: { chain: ChainKey; address: string }[] } | null {
  const name = process.env.NEXT_PUBLIC_PLATFORM_TOKEN_NAME || project.platformToken.name;
  const ticker = process.env.NEXT_PUBLIC_PLATFORM_TOKEN_TICKER || project.platformToken.ticker;
  const contracts = (Object.keys(project.platformToken.contracts) as ChainKey[])
    .map((chain) => ({
      chain,
      address: process.env[`NEXT_PUBLIC_PLATFORM_CA_${chain.toUpperCase()}`] || project.platformToken.contracts[chain],
    }))
    .filter((c) => /^0x[0-9a-fA-F]{40}$/.test(c.address) && !/^0x0{40}$/.test(c.address));
  if (!name || !contracts.length) return null;
  return { name, ticker, contracts };
}

export const features = {
  /** Telegram Link Shield bot: off until a bot token is configured. */
  telegram: process.env.NEXT_PUBLIC_FEATURE_TELEGRAM === "1",
  /**
   * Post-launch tools. Built and tested; each one is off ("Coming soon" page, its API answers 404)
   * until its flag is "1" at build time. Turn on one at a time, see docs/STATUS.md.
   */
  autopsy: process.env.NEXT_PUBLIC_FEATURE_AUTOPSY === "1",
  protect: process.env.NEXT_PUBLIC_FEATURE_PROTECT_RPC === "1",
  score: process.env.NEXT_PUBLIC_FEATURE_SCORE === "1",
  watch: process.env.NEXT_PUBLIC_FEATURE_SKILL_WATCH === "1",
};

export type LaunchFeature = "autopsy" | "protect" | "score" | "watch";

/** An https store listing on the given host, or null. */
export const storeUrl = (raw: string | undefined, host: RegExp): string | null => {
  try {
    const u = new URL((raw ?? "").trim());
    return u.protocol === "https:" && host.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
};

/**
 * Public store listings for the browser extension. While a URL is empty, /extension offers the
 * signed zip from this site; once set, the store link is the main install button everywhere.
 */
export const extensionStores = {
  chrome: storeUrl(process.env.NEXT_PUBLIC_EXTENSION_CHROME_URL || project.extension.chromeWebStoreUrl, /^chromewebstore\.google\.com$/),
  edge: storeUrl(process.env.NEXT_PUBLIC_EXTENSION_EDGE_URL || project.extension.edgeAddonsUrl, /^microsoftedge\.microsoft\.com$/),
};

/** How people install the CLI. Until the npm package is published, the site serves a single-file build. */
export const cli = {
  npmPackage: project.cli.npmPackage,
  published: process.env.NEXT_PUBLIC_CLI_PUBLISHED === "1" || project.cli.published,
  /** Command prefix used in examples. */
  get run(): string {
    return this.published ? `npx ${this.npmPackage}` : "node morblet.mjs";
  },
};

/**
 * Reads a launch flag at call time (API routes and tests). Each name is written out in full so Next.js
 * can inline it at build time, the same as `features`.
 */
export function featureOn(key: LaunchFeature): boolean {
  switch (key) {
    case "autopsy":
      return process.env.NEXT_PUBLIC_FEATURE_AUTOPSY === "1";
    case "protect":
      return process.env.NEXT_PUBLIC_FEATURE_PROTECT_RPC === "1";
    case "score":
      return process.env.NEXT_PUBLIC_FEATURE_SCORE === "1";
    case "watch":
      return process.env.NEXT_PUBLIC_FEATURE_SKILL_WATCH === "1";
  }
}
