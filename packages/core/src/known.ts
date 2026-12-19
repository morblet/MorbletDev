/**
 * Labels for well-known contracts. A label identifies a contract; it is not a
 * statement that interacting with it is safe. Addresses are lowercase.
 * Sources are listed in docs/DECISIONS.md (official docs of each project).
 */
export interface KnownContract {
  label: string;
  kind: "dex" | "nft-market" | "permit" | "safe" | "utility" | "token" | "wallet";
  /** Chain ids where this address is known; empty = same address on every chain listed in CHAINS. */
  chains?: number[];
}

const K: Record<string, KnownContract> = {
  "0x000000000022d473030f116ddee9f6b43ac78ba3": { label: "Uniswap Permit2", kind: "permit" },
  "0xca11bde05977b3631167028862be2a173976ca11": { label: "Multicall3", kind: "utility" },
  "0x7a250d5630b4cf539739df2c5dacb4c659f2488d": { label: "Uniswap V2 Router 02", kind: "dex", chains: [1] },
  "0xe592427a0aece92de3edee1f18e0157c05861564": { label: "Uniswap V3 SwapRouter", kind: "dex", chains: [1, 10, 42161] },
  "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45": { label: "Uniswap SwapRouter02", kind: "dex", chains: [1, 10, 42161] },
  "0x2626664c2603336e57b271c5c0b26f421741e481": { label: "Uniswap SwapRouter02", kind: "dex", chains: [8453] },
  "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad": { label: "Uniswap Universal Router", kind: "dex" },
  "0x1111111254eeb25477b68fb85ed929f73a960582": { label: "1inch Router v5", kind: "dex" },
  "0x111111125421ca6dc452d289314280a0f8842a65": { label: "1inch Router v6", kind: "dex" },
  "0xdef1c0ded9bec7f1a1670819833240f027b25eff": { label: "0x Exchange Proxy", kind: "dex" },
  "0x00000000000000adc04c56bf30ac9d3c0aaf14dc": { label: "Seaport 1.5", kind: "nft-market" },
  "0x0000000000000068f116a894984e2db1123eb395": { label: "Seaport 1.6", kind: "nft-market" },
  "0x1e0049783f008a0085193e00003d00cd54003c71": { label: "OpenSea Conduit", kind: "nft-market" },
  "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2": { label: "WETH", kind: "token", chains: [1] },
  "0x4200000000000000000000000000000000000006": { label: "WETH", kind: "token", chains: [8453, 10] },
  "0xd9db270c1b5e3bd161e8c8503c55ceabee709552": { label: "Safe 1.3.0 singleton", kind: "safe" },
  "0x3e5c63644e683549055b9be8653de26e0b4cd36e": { label: "Safe 1.3.0 L2 singleton", kind: "safe" },
  "0x41675c099f32341bf84bfc5382af534df5c7461a": { label: "Safe 1.4.1 singleton", kind: "safe" },
  "0x29fcb43b46531bca003ddc8fcb67ffe91900c762": { label: "Safe 1.4.1 L2 singleton", kind: "safe" },
  "0x40a2accbd92bca938b02010e17a5b8929b49130d": { label: "Safe MultiSendCallOnly 1.3.0", kind: "safe" },
  "0xa238cbeb142c10ef7ad8442c6d1f9e89e07e7761": { label: "Safe MultiSend 1.3.0", kind: "safe" },
  "0x9641d764fc13c8b624c04430c7356c1c7c8102e2": { label: "Safe MultiSendCallOnly 1.4.1", kind: "safe" },
  "0x38869bf66a61cf6bdb996a6ae40d5853fd43b526": { label: "Safe MultiSend 1.4.1", kind: "safe" },
  "0x63c0c19a282a1b52b07dd5a65b58948a07dae32b": { label: "MetaMask EIP-7702 delegator", kind: "wallet" },
  "0x5a7fc11397e9a8ad41bf10bf13f22b0a63f96f6d": { label: "Ambire EIP-7702 account", kind: "wallet" },
};

/** Safe contracts that are expected targets of a DELEGATECALL (operation = 1). */
export const SAFE_DELEGATECALL_ALLOWED = new Set([
  "0x40a2accbd92bca938b02010e17a5b8929b49130d",
  "0xa238cbeb142c10ef7ad8442c6d1f9e89e07e7761",
  "0x9641d764fc13c8b624c04430c7356c1c7c8102e2",
  "0x38869bf66a61cf6bdb996a6ae40d5853fd43b526",
]);

export function knownContract(address: string | undefined, chainId?: number): KnownContract | undefined {
  if (!address) return undefined;
  const hit = K[address.toLowerCase()];
  if (!hit) return undefined;
  if (hit.chains && chainId !== undefined && !hit.chains.includes(chainId)) return undefined;
  return hit;
}

export const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
export const MULTICALL3 = "0xca11bde05977b3631167028862be2a173976ca11";
