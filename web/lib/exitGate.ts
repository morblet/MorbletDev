import { isAddress } from "viem";

/**
 * Destination checks for Panic Button (/exit).
 *
 * The destination only ever comes from what the user types on the page. Nothing here, and nothing in
 * ExitTool, reads it from the URL, a query string, a hash or storage, so a link from someone else can't fill it.
 */

const norm = (s: string) => s.trim().toLowerCase();

/** A valid EVM address, checksum not required (people type it by hand). */
export function isDestination(value: string): boolean {
  return isAddress(value.trim(), { strict: false });
}

/** Both entries are the same valid address (case does not matter). */
export function destinationsMatch(first: string, second: string): boolean {
  return isDestination(first) && norm(first) === norm(second);
}

/** The last four characters of the address, which the user retypes before the first transaction. */
export function destinationTail(address: string): string {
  return norm(address).slice(-4);
}

/** The retyped tail is exactly the last four characters of the destination (case does not matter). */
export function tailConfirmed(address: string, typed: string): boolean {
  return isDestination(address) && norm(typed).length === 4 && norm(typed) === destinationTail(address);
}

/** The full address split into groups of four after the 0x, so it is easy to read aloud and compare. */
export function addressGroups(address: string): string[] {
  const a = address.trim();
  const body = a.startsWith("0x") || a.startsWith("0X") ? a.slice(2) : a;
  const groups: string[] = [];
  for (let i = 0; i < body.length; i += 4) groups.push(body.slice(i, i + 4));
  return groups;
}
