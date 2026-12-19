"use client";

import { useState, type FormEvent } from "react";
import { useAccount } from "wagmi";
import { isAddress } from "viem";
import { useAddressPrefill } from "@/lib/prefill";
import { ChainPicker } from "./ChainPicker";
import { Button, Label, inputClass } from "./ui";

export interface AddressQuery {
  chainId: number;
  address: string;
}

/** Chain + address input shared by the wallet tools. Prefills the connected wallet once. */
export function AddressForm({ onSubmit, loading, cta, initialChain = 8453 }: { onSubmit: (q: AddressQuery) => void; loading?: boolean; cta: string; initialChain?: number }) {
  const { address: connected, chainId: connectedChain } = useAccount();
  const [chainId, setChainId] = useState(initialChain);
  const [address, setAddress] = useState("");
  const [touched, setTouched] = useState(false);
  const [chainTouched, setChainTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A link from another Morblet tool (?chain=&address=) fills the form; the user still presses the button.
  const prefill = useAddressPrefill();

  // The connected wallet fills the address and chain until the user changes them.
  const addressValue = touched ? address : (prefill.address ?? connected ?? "");
  const chainValue = touched || chainTouched ? chainId : (prefill.chainId ?? connectedChain ?? chainId);

  function submit(e: FormEvent) {
    e.preventDefault();
    const a = addressValue.trim();
    if (!isAddress(a, { strict: false })) {
      setError("Enter a valid 0x address (42 characters).");
      return;
    }
    setError(null);
    onSubmit({ chainId: chainValue, address: a });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <Label>Chain</Label>
        <ChainPicker
          value={chainValue}
          onChange={(id) => {
            setChainTouched(true);
            setChainId(id);
          }}
        />
      </div>
      <div>
        <Label htmlFor="addr" hint={connected ? "Connected wallet filled in" : "Works without connecting"}>
          Wallet address
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="addr"
            className={`${inputClass} font-mono`}
            placeholder="0x…"
            value={addressValue}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!!error}
            aria-describedby={error ? "addr-err" : undefined}
            onChange={(e) => {
              setTouched(true);
              setAddress(e.target.value);
            }}
          />
          <Button type="submit" loading={loading} className="shrink-0 sm:w-40">
            {cta}
          </Button>
        </div>
        {error && (
          <p id="addr-err" className="mt-1.5 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}
