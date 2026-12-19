"use client";

import { useSyncExternalStore } from "react";
import { isAddress } from "viem";
import { chainById } from "@morblet/core";

const noop = () => () => {};

/**
 * ?chain=<id>&address=<0x…> from the page URL, read after hydration (the server render has no query).
 * Used only to fill the read-only wallet checks when another tool links to them; never runs anything.
 */
export function useAddressPrefill(): { chainId?: number; address?: string } {
  const search = useSyncExternalStore(noop, () => window.location.search, () => "");
  if (!search) return {};
  const q = new URLSearchParams(search);
  const a = (q.get("address") ?? "").trim();
  const c = Number(q.get("chain"));
  return { address: isAddress(a, { strict: false }) ? a : undefined, chainId: chainById(c) ? c : undefined };
}

/** Link to a read-only wallet tool with the address filled in. */
export function prefillHref(path: string, chainId: number, address: string): string {
  return `${path}?chain=${chainId}&address=${address}`;
}
