import { verdictOf, type Flag, type Verdict } from "../types";

/** Official domains of popular crypto apps. Lookalikes of these are flagged. */
export const OFFICIAL_DOMAINS: Record<string, string> = {
  "uniswap.org": "Uniswap",
  "metamask.io": "MetaMask",
  "opensea.io": "OpenSea",
  "pancakeswap.finance": "PancakeSwap",
  "aave.com": "Aave",
  "lido.fi": "Lido",
  "curve.finance": "Curve",
  "revoke.cash": "Revoke.cash",
  "safe.global": "Safe",
  "robinhood.com": "Robinhood",
  "base.org": "Base",
  "coinbase.com": "Coinbase",
  "binance.com": "Binance",
  "phantom.com": "Phantom",
  "phantom.app": "Phantom",
  "rabby.io": "Rabby",
  "jup.ag": "Jupiter",
  "raydium.io": "Raydium",
  "pump.fun": "pump.fun",
  "hyperliquid.xyz": "Hyperliquid",
  "blur.io": "Blur",
  "magiceden.io": "Magic Eden",
  "etherscan.io": "Etherscan",
  "basescan.org": "BaseScan",
  "arbiscan.io": "Arbiscan",
  "arbitrum.io": "Arbitrum",
  "optimism.io": "Optimism",
  "polymarket.com": "Polymarket",
  "zora.co": "Zora",
  "1inch.io": "1inch",
  "ledger.com": "Ledger",
  "trezor.io": "Trezor",
  "trustwallet.com": "Trust Wallet",
  "kraken.com": "Kraken",
  "eigenlayer.xyz": "EigenLayer",
  "ethena.fi": "Ethena",
  "pendle.finance": "Pendle",
  "morpho.org": "Morpho",
  "compound.finance": "Compound",
  "stargate.finance": "Stargate",
  "layerzero.network": "LayerZero",
  "debank.com": "DeBank",
  "blockscout.com": "Blockscout",
  "solscan.io": "Solscan",
  "dexscreener.com": "DEX Screener",
};

const RISKY_TLDS = new Set([
  "zip", "mov", "xyz", "top", "click", "link", "live", "site", "online", "icu", "buzz", "rest", "cfd", "sbs", "lol",
  "monster", "quest", "gq", "tk", "ml", "cf", "ga", "work", "support", "claims", "app", "network", "pro", "info",
]);

/** Brand labels that are also everyday words; only flagged with crypto words nearby. */
const GENERIC_LABELS = new Set(["base", "safe", "blur", "curve", "ledger", "compound", "kraken", "phantom", "optimism", "morpho", "pendle", "zora", "lido", "aave", "debank"]);

const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "ow.ly", "shorturl.at", "linktr.ee", "t.ly", "bitly.ws"]);

const BAIT = /(claim|airdrop|reward|giveaway|bonus|free-?mint|migrat|validat|rectif|synchron|wallet-?connect|walletconnect|restore|recover|unlock|verify-?wallet|dapp-?fix|revoke-?all|refund|compensat|eligib)/i;

// Characters that look like Latin letters (Cyrillic, Greek, fullwidth...).
const CONFUSABLES: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "һ": "h", "ӏ": "l", "ո": "n", "ս": "u",
  "α": "a", "ο": "o", "ρ": "p", "ν": "v", "τ": "t", "ι": "i", "κ": "k", "μ": "u",
  "ı": "i", "ł": "l", "ø": "o", "ß": "b", "ɑ": "a", "ʋ": "v", "ỿ": "y",
};

export interface LinkReport {
  input: string;
  url?: string;
  host?: string;
  registrable?: string;
  verdict: Verdict;
  flags: Flag[];
  official?: string;
  impersonates?: string;
}

/** Last two labels, or three for common second-level suffixes like co.uk. */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const sl = parts.slice(-2).join(".");
  if (/^(co|com|net|org|gov|ac|edu)\.[a-z]{2}$/.test(sl)) return parts.slice(-3).join(".");
  return sl;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]!;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length]!;
}

export function skeleton(s: string): string {
  return [...s.toLowerCase()]
    .map((c) => CONFUSABLES[c] ?? c)
    .join("")
    .replace(/rn/g, "m")
    .replace(/vv/g, "w")
    .replace(/0/g, "o")
    .replace(/1/g, "l")
    .replace(/[il]/g, "l");
}

/** RFC 3492 punycode decoder for a single label (without the xn-- prefix). */
export function punycodeDecode(input: string): string {
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  let n = 128, i = 0, bias = 72;
  const out: number[] = [];
  const d = input.lastIndexOf("-");
  for (let j = 0; j < Math.max(0, d); j++) out.push(input.charCodeAt(j));
  const adapt = (delta: number, numPoints: number, first: boolean) => {
    delta = first ? Math.floor(delta / damp) : delta >> 1;
    delta += Math.floor(delta / numPoints);
    let k = 0;
    while (delta > ((base - tMin) * tMax) >> 1) {
      delta = Math.floor(delta / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
  };
  for (let pos = d > 0 ? d + 1 : 0; pos < input.length; ) {
    const oldi = i;
    for (let w = 1, k = base; ; k += base) {
      if (pos >= input.length) throw new Error("bad punycode");
      const c = input.charCodeAt(pos++);
      const digit = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base;
      if (digit >= base) throw new Error("bad punycode");
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    bias = adapt(i - oldi, out.length + 1, oldi === 0);
    n += Math.floor(i / (out.length + 1));
    i %= out.length + 1;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

export function hostToUnicode(host: string): string {
  return host
    .split(".")
    .map((l) => {
      if (!l.startsWith("xn--")) return l;
      try {
        return punycodeDecode(l.slice(4));
      } catch {
        return l;
      }
    })
    .join(".");
}

export function analyzeLink(input: string, blocklisted?: (host: string) => boolean): LinkReport {
  const flags: Flag[] = [];
  const raw = input.trim();
  const report: LinkReport = { input: raw, verdict: "clear", flags };
  if (!raw) {
    report.verdict = "review";
    flags.push({ id: "empty", severity: "warning", title: "No link", detail: "Paste a link to check." });
    return report;
  }
  if (/^(javascript|data|vbscript|file):/i.test(raw)) {
    flags.push({ id: "script-url", severity: "danger", title: "Not a web page", detail: "This link runs code or opens a file instead of a website." });
    report.verdict = "danger";
    return report;
  }
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    flags.push({ id: "bad-url", severity: "warning", title: "Not a valid link", detail: "Check that you copied the whole link." });
    report.verdict = "review";
    return report;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    flags.push({ id: "scheme", severity: "warning", title: `Opens ${url.protocol.replace(":", "")}`, detail: "This isn't a normal web link." });
  }
  const host = url.hostname.toLowerCase();
  report.url = url.toString();
  report.host = hostToUnicode(host);
  const reg = registrableDomain(host);
  report.registrable = reg;

  if (OFFICIAL_DOMAINS[reg]) {
    report.official = OFFICIAL_DOMAINS[reg];
  }

  if (blocklisted?.(host)) {
    flags.push({ id: "blocklist", severity: "danger", title: "Known phishing site", detail: "This domain is on a public crypto phishing blocklist." });
  }
  if (url.protocol === "http:") flags.push({ id: "no-tls", severity: "warning", title: "Not encrypted", detail: "The connection isn't HTTPS. Real crypto apps always use HTTPS." });
  if (url.username || url.password) flags.push({ id: "userinfo", severity: "danger", title: "Hidden real address", detail: "Text before @ in a link hides where it really goes." });
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) flags.push({ id: "ip-host", severity: "warning", title: "Raw IP address", detail: "Real apps use a domain name, not a number." });
  if (host.split(".").some((l) => l.startsWith("xn--"))) flags.push({ id: "punycode", severity: "danger", title: "Look-alike letters", detail: "The domain uses non-Latin characters that can imitate a real name." });
  if (SHORTENERS.has(reg) || SHORTENERS.has(host)) flags.push({ id: "shortener", severity: "warning", title: "Short link", detail: "The real destination is hidden. Open the official site directly instead." });

  if (!report.official) {
    const regLabel = hostToUnicode(reg).split(".")[0] ?? "";
    const tld = reg.split(".").pop() ?? "";
    const sk = skeleton(regLabel);
    const cryptoContext = BAIT.test(host) || /(wallet|swap|dapp|connect|bridge|stake|token|nft|mint|defi|finance|exchange|app)/i.test(host.replace(reg, "") + regLabel);
    for (const [domain, brand] of Object.entries(OFFICIAL_DOMAINS)) {
      const label = domain.split(".")[0]!;
      if (label.length < 4) continue;
      const brandSk = skeleton(label);
      const generic = GENERIC_LABELS.has(label);
      if (sk === brandSk) {
        report.impersonates = brand;
        flags.push({
          id: "typosquat",
          severity: generic && !cryptoContext ? "warning" : "danger",
          title: `Imitates ${brand}`,
          detail: `This is not ${domain}. The name copies it with a different ending or look-alike letters.`,
        });
        break;
      }
      const dist = levenshtein(sk, brandSk);
      if (label.length >= 5 && (!generic || cryptoContext) && dist > 0 && dist <= (label.length >= 8 ? 2 : 1) && sk[0] === brandSk[0]) {
        report.impersonates = brand;
        flags.push({ id: "typosquat", severity: "danger", title: `Imitates ${brand}`, detail: `This is not ${domain}. The name is one or two characters off.` });
        break;
      }
      const containsBrand = host.includes(label) || sk.includes(brandSk);
      if (containsBrand && (!GENERIC_LABELS.has(label) || cryptoContext)) {
        report.impersonates = brand;
        flags.push({ id: "brand-in-domain", severity: "danger", title: `Uses the ${brand} name`, detail: `${brand}'s real site is ${domain}. This domain only contains the name.` });
        break;
      }
    }
    if (RISKY_TLDS.has(tld) && !report.impersonates) {
      flags.push({ id: "risky-tld", severity: "info", title: `.${tld} domain`, detail: "Many phishing sites use cheap domain endings like this one." });
    }
  }

  const pathAndHost = `${host}${url.pathname}`;
  if (BAIT.test(pathAndHost) && !report.official) {
    flags.push({ id: "bait", severity: "warning", title: "Bait words", detail: "Words like claim, airdrop or migrate are the most common phishing hooks." });
  }
  if (host.split(".").length > 4) flags.push({ id: "deep-subdomain", severity: "info", title: "Long subdomain", detail: "Long hostnames can push the real domain out of view." });

  report.verdict = verdictOf(flags);
  return report;
}
