import { defineChain, type Chain } from "viem";
import { arbitrum, base, mainnet, optimism } from "viem/chains";

/** Robinhood Chain mainnet (Arbitrum Orbit L2). Facts logged in docs/DECISIONS.md. */
export const robinhood = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" },
  },
});

export type ChainKey = "ethereum" | "base" | "arbitrum" | "optimism" | "robinhood";

export interface ChainInfo {
  key: ChainKey;
  id: number;
  name: string;
  short: string;
  viem: Chain;
  /** Public RPCs, tried in order after any configured private ones. */
  publicRpcs: string[];
  explorer: string;
  /** Blockscout instance with the Etherscan-compatible `/api` and `/api/v2`. */
  blockscout: string;
  /** Whether Etherscan API v2 serves this chain id. */
  etherscanV2: boolean;
  logo: string;
}

export const CHAINS: ChainInfo[] = [
  {
    key: "ethereum",
    id: 1,
    name: "Ethereum",
    short: "ETH",
    viem: mainnet,
    publicRpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com", "https://cloudflare-eth.com"],
    explorer: "https://etherscan.io",
    blockscout: "https://eth.blockscout.com",
    etherscanV2: true,
    logo: "/logos/chains/ethereum.png",
  },
  {
    key: "base",
    id: 8453,
    name: "Base",
    short: "Base",
    viem: base,
    publicRpcs: ["https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://base.llamarpc.com"],
    explorer: "https://basescan.org",
    blockscout: "https://base.blockscout.com",
    etherscanV2: true,
    logo: "/logos/chains/base.svg",
  },
  {
    key: "arbitrum",
    id: 42161,
    name: "Arbitrum One",
    short: "Arbitrum",
    viem: arbitrum,
    publicRpcs: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"],
    explorer: "https://arbiscan.io",
    blockscout: "https://arbitrum.blockscout.com",
    etherscanV2: true,
    logo: "/logos/chains/arbitrum.svg",
  },
  {
    key: "optimism",
    id: 10,
    name: "OP Mainnet",
    short: "OP",
    viem: optimism,
    publicRpcs: ["https://mainnet.optimism.io", "https://optimism-rpc.publicnode.com"],
    explorer: "https://optimistic.etherscan.io",
    blockscout: "https://explorer.optimism.io",
    etherscanV2: true,
    logo: "/logos/chains/optimism.png",
  },
  {
    key: "robinhood",
    id: 4663,
    name: "Robinhood Chain",
    short: "Robinhood",
    viem: robinhood,
    publicRpcs: ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood-rpc.publicnode.com"],
    explorer: "https://robinhoodchain.blockscout.com",
    blockscout: "https://robinhoodchain.blockscout.com",
    etherscanV2: false,
    logo: "/logos/chains/robinhood.webp",
  },
];

export function chainById(id: number): ChainInfo | undefined {
  return CHAINS.find((c) => c.id === id);
}

export function chainByKey(key: string): ChainInfo | undefined {
  return CHAINS.find((c) => c.key === key);
}

export function explorerAddress(chain: ChainInfo, address: string): string {
  return `${chain.explorer}/address/${address}`;
}

export function explorerTx(chain: ChainInfo, hash: string): string {
  return `${chain.explorer}/tx/${hash}`;
}
