import { formatUnits, getAddress, isAddress } from "viem";

export const MAX_UINT256 = (1n << 256n) - 1n;
export const MAX_UINT160 = (1n << 160n) - 1n;

/** Treats anything at or above 2^(bits-8) as "unlimited", which covers max values and near-max tricks. */
export function isUnlimited(raw: bigint, bits = 256): boolean {
  return raw >= 1n << BigInt(bits - 8);
}

export function shortAddress(a: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return a;
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function checksum(a: string): string {
  return isAddress(a, { strict: false }) ? getAddress(a) : a;
}

/** Human amount with grouping, never rounding up, with "<" for dust. */
export function formatAmount(raw: bigint, decimals: number, maxFraction = 4): string {
  if (raw === 0n) return "0";
  const s = formatUnits(raw, decimals);
  const [int = "0", frac = ""] = s.split(".");
  const grouped = BigInt(int).toLocaleString("en-US");
  const cut = frac.slice(0, maxFraction).replace(/0+$/, "");
  if (int === "0" && !cut) return `<0.${"0".repeat(maxFraction - 1)}1`;
  return cut ? `${grouped}.${cut}` : grouped;
}

/** Every digit, for limits and amounts a person compares (policy reasons): 0.00003, not "<0.0001". */
export function formatExact(raw: bigint, decimals: number): string {
  const s = formatUnits(raw, decimals);
  const [int = "0", frac = ""] = s.split(".");
  const grouped = BigInt(int).toLocaleString("en-US");
  return frac ? `${grouped}.${frac}` : grouped;
}

export function formatDuration(seconds: number): string {
  const abs = Math.abs(seconds);
  const days = Math.floor(abs / 86400);
  if (days >= 365) return `${(days / 365).toFixed(days >= 3650 ? 0 : 1)} years`;
  if (days >= 1) return `${days} day${days === 1 ? "" : "s"}`;
  const hours = Math.floor(abs / 3600);
  if (hours >= 1) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const mins = Math.max(1, Math.floor(abs / 60));
  return `${mins} minute${mins === 1 ? "" : "s"}`;
}

export function toBigInt(v: unknown): bigint | null {
  try {
    if (typeof v === "bigint") return v;
    if (typeof v === "number" && Number.isFinite(v)) return BigInt(Math.trunc(v));
    if (typeof v === "string" && v.trim() !== "") return BigInt(v.trim());
  } catch {
    return null;
  }
  return null;
}
