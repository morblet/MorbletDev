"use client";

import { useAccount, useConnect, useDisconnect } from "wagmi";
import { shortAddress } from "@morblet/core";
import { Button } from "./ui";

/** Injected wallets only, discovered through EIP-6963. */
export function ConnectButton({ className }: { className?: string }) {
  const { address, isConnected, status } = useAccount();
  const { connectors, connect, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();

  if (isConnected && address) {
    return (
      <Button variant="secondary" className={className} onClick={() => disconnect()} title="Disconnect">
        <span className="size-2 rounded-[1px] bg-clear" aria-hidden />
        <span className="font-mono">{shortAddress(address)}</span>
      </Button>
    );
  }
  // Prefer a discovered wallet (EIP-6963) over the generic injected one.
  const list = connectors.filter((c) => c.id !== "injected");
  const connector = list[0] ?? connectors[0];
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        className={className}
        loading={isPending || status === "reconnecting"}
        onClick={() => connector && connect({ connector })}
        disabled={!connector}
      >
        {connector && connector.id !== "injected" ? `Connect ${connector.name}` : "Connect wallet"}
      </Button>
      {error && <p className="text-xs text-danger">{/rejected|denied/i.test(error.message) ? "Connection cancelled." : "This browser has no wallet yet. Add a wallet extension and come back."}</p>}
    </div>
  );
}
