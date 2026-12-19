"use client";

import { useConfig } from "wagmi";
import { getAccount, sendTransaction, switchChain, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import type { Abi } from "viem";

export interface ContractCall {
  address: `0x${string}`;
  abi: Abi | readonly unknown[];
  functionName: string;
  args: readonly unknown[];
}

/** Sends through the user's own wallet, switching chain first, and waits for the receipt. */
export function useWalletTx() {
  const config = useConfig();

  async function ensureChain(chainId: number) {
    if (getAccount(config).chainId !== chainId) await switchChain(config, { chainId: chainId as never });
  }

  async function wait(hash: `0x${string}`, chainId: number) {
    const r = await waitForTransactionReceipt(config, { hash, chainId: chainId as never, timeout: 180_000 });
    if (r.status !== "success") throw new Error("The transaction failed on-chain (reverted).");
    return hash;
  }

  return {
    /** Asks the wallet to sign; resolves with the hash as soon as it is sent. */
    async write(chainId: number, call: ContractCall): Promise<`0x${string}`> {
      await ensureChain(chainId);
      return writeContract(config, { ...call, chainId } as unknown as Parameters<typeof writeContract>[1]);
    },
    async send(chainId: number, to: `0x${string}`, value: bigint): Promise<`0x${string}`> {
      await ensureChain(chainId);
      return sendTransaction(config, { to, value, chainId } as unknown as Parameters<typeof sendTransaction>[1]);
    },
    wait,
  };
}
