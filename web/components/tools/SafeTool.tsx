"use client";

import { useState, type FormEvent } from "react";
import { isAddress, isHex } from "viem";
import { computeSafeTx, type SafeTxResult } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { ChainPicker } from "../ChainPicker";
import { AddressChip, Button, CopyButton, ErrorBox, FlagList, Label, VerdictBanner, inputClass } from "../ui";

const ZERO = "0x0000000000000000000000000000000000000000";

interface Form {
  safe: string;
  version: string;
  to: string;
  value: string;
  data: string;
  operation: "0" | "1";
  safeTxGas: string;
  baseGas: string;
  gasPrice: string;
  gasToken: string;
  refundReceiver: string;
  nonce: string;
}

const EMPTY: Form = { safe: "", version: "1.4.1", to: "", value: "0", data: "0x", operation: "0", safeTxGas: "0", baseGas: "0", gasPrice: "0", gasToken: ZERO, refundReceiver: ZERO, nonce: "" };

function big(v: string, name: string): bigint {
  const s = v.trim();
  if (!/^\d+$/.test(s)) throw new Error(`${name} needs a whole number in wei or base units, with no decimals.`);
  return BigInt(s);
}

interface SafeInfo {
  isContract: boolean;
  safe: { version: string; nonce: string; threshold: string; owners: string[] } | null;
}

export function SafeTool() {
  const [chainId, setChainId] = useState(8453);
  const [f, setF] = useState<Form>(EMPTY);
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMsg, setLoadMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SafeTxResult | null>(null);
  const [owners, setOwners] = useState<{ threshold: string; owners: string[] } | null>(null);
  const [shown, setShown] = useState("");

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function loadSafe() {
    setLoadMsg(null);
    setError(null);
    if (!isAddress(f.safe.trim(), { strict: false })) return setError("Enter the Safe address first.");
    setLoading(true);
    try {
      const r = await api<SafeInfo>(`/api/contract?chain=${chainId}&address=${f.safe.trim()}`);
      if (!r.isContract || !r.safe) {
        setOwners(null);
        setError("No Safe found at this address on this chain.");
        return;
      }
      setF((p) => ({ ...p, version: r.safe!.version, nonce: p.nonce || r.safe!.nonce }));
      setOwners({ threshold: r.safe.threshold, owners: r.safe.owners });
      setLoadMsg(`Safe ${r.safe.version} with next nonce ${r.safe.nonce}; it needs ${r.safe.threshold} of ${r.safe.owners.length} owner signatures.`);
    } catch (e) {
      setError(`Reading the Safe failed: ${errorText(e)}`);
    } finally {
      setLoading(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    try {
      for (const [k, label] of [["safe", "Safe address"], ["to", "To"], ["gasToken", "Gas token"], ["refundReceiver", "Refund receiver"]] as const) {
        if (!isAddress(f[k].trim(), { strict: false })) throw new Error(`${label} must be a valid 0x address.`);
      }
      const data = f.data.trim() || "0x";
      if (!isHex(data) || data.length % 2 !== 0) throw new Error("Data must be 0x followed by hex bytes.");
      if (!/^\d+\.\d+\.\d+$/.test(f.version.trim())) throw new Error("Safe version looks like 1.4.1.");
      if (!f.nonce.trim()) throw new Error("Enter the nonce. Load it from the chain or copy it from the Safe app.");
      setResult(
        computeSafeTx({
          chainId,
          safe: f.safe.trim(),
          version: f.version.trim(),
          to: f.to.trim(),
          value: big(f.value, "Value"),
          data: data as `0x${string}`,
          operation: f.operation === "1" ? 1 : 0,
          safeTxGas: big(f.safeTxGas, "safeTxGas"),
          baseGas: big(f.baseGas, "baseGas"),
          gasPrice: big(f.gasPrice, "gasPrice"),
          gasToken: f.gasToken.trim(),
          refundReceiver: f.refundReceiver.trim(),
          nonce: big(f.nonce, "Nonce"),
        }),
      );
    } catch (err) {
      setError(errorText(err));
    }
  }

  const shownClean = shown.trim().toLowerCase();
  const match = result && shownClean ? [result.safeTxHash, result.domainHash, result.messageHash].map((h) => h.toLowerCase()).includes(shownClean) : null;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form onSubmit={submit} className="min-w-0 space-y-4" noValidate>
        <div>
          <Label>Chain</Label>
          <ChainPicker value={chainId} onChange={setChainId} />
        </div>
        <div>
          <Label htmlFor="safe">Safe address</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="safe" className={`${inputClass} font-mono`} placeholder="0x…" value={f.safe} onChange={set("safe")} spellCheck={false} autoComplete="off" />
            <Button type="button" variant="secondary" loading={loading} onClick={loadSafe} className="shrink-0">
              Load from chain
            </Button>
          </div>
          {loadMsg && <p className="mt-1.5 text-sm text-clear">{loadMsg}</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="ver">Safe version</Label>
            <input id="ver" className={`${inputClass} font-mono`} value={f.version} onChange={set("version")} spellCheck={false} />
          </div>
          <div>
            <Label htmlFor="nonce">Nonce</Label>
            <input id="nonce" className={`${inputClass} font-mono`} value={f.nonce} onChange={set("nonce")} inputMode="numeric" spellCheck={false} />
          </div>
        </div>
        <div>
          <Label htmlFor="sto">To</Label>
          <input id="sto" className={`${inputClass} font-mono`} placeholder="0x…" value={f.to} onChange={set("to")} spellCheck={false} autoComplete="off" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="val" hint="in wei">
              Value
            </Label>
            <input id="val" className={`${inputClass} font-mono`} value={f.value} onChange={set("value")} inputMode="numeric" spellCheck={false} />
          </div>
          <div>
            <Label htmlFor="op">Operation</Label>
            <select id="op" className={inputClass} value={f.operation} onChange={set("operation")}>
              <option value="0">Call (0)</option>
              <option value="1">Delegatecall (1)</option>
            </select>
          </div>
        </div>
        <div>
          <Label htmlFor="data">Data</Label>
          <textarea id="data" className={`${inputClass} h-28 resize-y font-mono text-[13px]`} value={f.data} onChange={set("data")} spellCheck={false} />
        </div>
        <button type="button" className="text-sm text-muted underline-offset-4 hover:text-text hover:underline" onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced}>
          {advanced ? "Hide" : "Show"} gas and refund settings
        </button>
        {advanced && (
          <div className="grid gap-4 sm:grid-cols-2">
            {(["safeTxGas", "baseGas", "gasPrice"] as const).map((k) => (
              <div key={k}>
                <Label htmlFor={k}>{k}</Label>
                <input id={k} className={`${inputClass} font-mono`} value={f[k]} onChange={set(k)} inputMode="numeric" spellCheck={false} />
              </div>
            ))}
            <div>
              <Label htmlFor="gt">gasToken</Label>
              <input id="gt" className={`${inputClass} font-mono`} value={f.gasToken} onChange={set("gasToken")} spellCheck={false} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="rr">refundReceiver</Label>
              <input id="rr" className={`${inputClass} font-mono`} value={f.refundReceiver} onChange={set("refundReceiver")} spellCheck={false} />
            </div>
          </div>
        )}
        <Button type="submit" className="w-full sm:w-auto">
          Compute hash
        </Button>
      </form>

      <div aria-live="polite" className="min-w-0 space-y-4">
        {error && <ErrorBox>{error}</ErrorBox>}
        {!result && !error && (
          <div className="rounded-[var(--radius-card)] border border-line bg-raised p-6 text-sm text-muted">
            <p className="font-semibold text-text">The hash is the truth</p>
            <p className="mt-2">Fill these in from the transaction details in the Safe app. When this hash equals the one on your hardware wallet, this exact transaction is what you are signing.</p>
          </div>
        )}
        {result && (
          <>
            <VerdictBanner verdict={result.verdict} title={result.verdict === "danger" ? "Don't sign this" : result.verdict === "review" ? "Check this before signing" : "Nothing unusual found"}>
              {result.call.summary}
            </VerdictBanner>
            <FlagList flags={result.flags} />
            <dl className="overflow-hidden rounded-[var(--radius-card)] border border-line">
              {[
                ["Safe tx hash", result.safeTxHash],
                ["Domain hash", result.domainHash],
                ["Message hash", result.messageHash],
              ].map(([label, value]) => (
                <div key={label} className="border-b border-line px-4 py-3 last:border-b-0">
                  <dt className="flex items-center justify-between text-sm text-faint">
                    {label}
                    <CopyButton value={value!} label={`Copy ${label}`} />
                  </dt>
                  <dd className="mt-1 break-all font-mono text-[13px] text-text">{value}</dd>
                </div>
              ))}
            </dl>
            <div>
              <Label htmlFor="shown" hint="Ledger and Trezor show one of these">
                Hash on your wallet screen
              </Label>
              <input id="shown" className={`${inputClass} font-mono`} placeholder="0x…" value={shown} onChange={(e) => setShown(e.target.value)} spellCheck={false} />
              {match === true && <p className="mt-1.5 text-sm text-clear">Same hash. This is the transaction your wallet wants signed.</p>}
              {match === false && <p className="mt-1.5 text-sm text-danger">Different hash. Stop: the wallet holds some other transaction than the one entered here.</p>}
            </div>
            {owners && (
              <div className="rounded-[var(--radius-card)] border border-line bg-raised p-4 text-sm">
                <p className="font-semibold text-text">
                  {owners.threshold} of {owners.owners.length} owners must sign
                </p>
                <ul className="mt-2 space-y-1">
                  {owners.owners.map((o) => (
                    <li key={o}>
                      <AddressChip address={o} chainId={chainId} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
