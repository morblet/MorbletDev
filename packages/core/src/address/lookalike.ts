export interface LookalikeMatch {
  address: string;
  lookalikeOf: string;
  prefix: number;
  suffix: number;
}

function body(a: string): string {
  return a.toLowerCase().replace(/^0x/, "");
}

export function isEvmAddress(a: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(a.trim());
}

/** Number of matching hex chars at the start and end (after 0x). */
export function sharedEnds(a: string, b: string): { prefix: number; suffix: number } {
  const x = body(a);
  const y = body(b);
  let prefix = 0;
  while (prefix < x.length && x[prefix] === y[prefix]) prefix++;
  let suffix = 0;
  while (suffix < x.length - prefix && x[x.length - 1 - suffix] === y[y.length - 1 - suffix]) suffix++;
  return { prefix, suffix };
}

/**
 * Poisoning addresses copy the first and last characters wallets show.
 * Two different addresses sharing 3+ leading and 3+ trailing hex chars, or
 * 6+ combined with at least 2 on each end, is very unlikely by chance
 * (about 1 in 16^6 per pair) and is treated as a lookalike.
 */
export function isLookalike(a: string, b: string): boolean {
  if (!isEvmAddress(a) || !isEvmAddress(b)) return false;
  if (body(a) === body(b)) return false;
  const { prefix, suffix } = sharedEnds(a, b);
  return (prefix >= 3 && suffix >= 3) || (prefix >= 2 && suffix >= 2 && prefix + suffix >= 7);
}

export function findLookalikes(candidates: string[], trusted: string[]): LookalikeMatch[] {
  const out: LookalikeMatch[] = [];
  const seen = new Set<string>();
  const trustedSet = new Set(trusted.map(body));
  for (const c of candidates) {
    if (trustedSet.has(body(c))) continue;
    for (const t of trusted) {
      if (isLookalike(c, t)) {
        const key = `${body(c)}:${body(t)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ address: c, lookalikeOf: t, ...sharedEnds(c, t) });
      }
    }
  }
  return out.sort((x, y) => y.prefix + y.suffix - (x.prefix + x.suffix));
}
