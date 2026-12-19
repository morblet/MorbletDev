"use client";

import { createConfig, http, injected } from "wagmi";
import { CHAINS } from "@morblet/core";
import type { Chain } from "viem";

const chains = CHAINS.map((c) => c.viem) as [Chain, ...Chain[]];

/** Reads go through our read-only proxy; the wallet sends transactions through its own RPC. */
export const wagmiConfig = createConfig({
  chains,
  connectors: [injected({ shimDisconnect: true })],
  transports: Object.fromEntries(CHAINS.map((c) => [c.id, http(`/api/rpc?chain=${c.id}`, { batch: true })])),
  ssr: true,
  multiInjectedProviderDiscovery: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
