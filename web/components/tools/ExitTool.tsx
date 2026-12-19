"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount, useConfig } from "wagmi";
import { estimateFeesPerGas, getBalance, readContract } from "wagmi/actions";
import { erc20Abi, formatEther } from "viem";
import { AlertOctagon, ArrowLeft, CheckCircle2, Circle, ExternalLink, Loader2, MinusCircle, XCircle } from "lucide-react";
import { chainById, explorerTx, formatAmount, knownContract, shortAddress } from "@morblet/core";
import { api, errorText } from "@/lib/api";
import { addressGroups, destinationsMatch, isDestination, tailConfirmed } from "@/lib/exitGate";
import { allowanceText, looksLikeSpam, revokeCall, tokenText, walletError, type ApprovalRow } from "@/lib/revoke";
import { useWalletTx } from "@/lib/useWalletTx";
import { ChainPicker } from "../ChainPicker";
import { ConnectButton } from "../ConnectButton";
import { Button, ErrorBox, Label, Skeleton, inputClass } from "../ui";
import type { HealthResponse } from "./WalletTool";

interface Balances {
  native: string;
  tokens: { token: string; balance: string; symbol?: string; decimals?: number }[];
  transfersChecked: number;
  unreadable?: number;
}

type StepKind = "revoke" | "token" | "native";
type StepStatus = "todo" | "wallet" | "pending" | "done" | "failed" | "skipped";

interface Step {
  id: string;
  kind: StepKind;
  title: string;
  detail: string;
  include: boolean;
  status: StepStatus;
  hash?: string;
  error?: string;
  approval?: ApprovalRow;
  token?: { address: string; symbol?: string; decimals?: number };
}

function cleanSymbol(symbol: string | undefined, token: string): string {
  if (!symbol) return shortAddress(token);
  return looksLikeSpam(symbol) ? `Spam token ${shortAddress(token)}` : symbol;
}

function buildPlan(h: HealthResponse, b: Balances): Step[] {
  const order = { danger: 0, warning: 1, info: 2 };
  const held = new Set(b.tokens.map((t) => t.token.toLowerCase()));
  const spam = new Set(b.tokens.filter((t) => looksLikeSpam(t.symbol)).map((t) => t.token.toLowerCase()));
  const revokes = h.approvals
    .filter((a) => !a.reasons.some((r) => r.startsWith("Expired")))
    .map<Step>((a) => {
      const tokenKey = a.token.toLowerCase();
      // NFT holdings aren't listed, so NFT approvals are always included. Token approvals only matter while you hold the token.
      const relevant = a.kind === "nft-all" || a.kind === "nft-single" || (held.has(tokenKey) && !spam.has(tokenKey));
      return {
        id: `r:${a.kind}:${a.token}:${a.spender}:${a.tokenId ?? ""}`,
        kind: "revoke",
        title: `Revoke ${tokenText(a)} (${allowanceText(a)})`,
        detail: relevant ? `Spender ${a.spenderLabel ?? shortAddress(a.spender)}` : `Spender ${a.spenderLabel ?? shortAddress(a.spender)}. Nothing left to guard, so unticked.`,
        include: relevant,
        status: "todo",
        approval: a,
      };
    })
    .sort((x, y) => Number(y.include) - Number(x.include) || order[x.approval!.risk] - order[y.approval!.risk]);
  // Several tokens with one symbol: copies made to look like the real one. Show the address so the user can tell them apart.
  const symbolCount = new Map<string, number>();
  for (const t of b.tokens) if (t.symbol) symbolCount.set(t.symbol.toLowerCase(), (symbolCount.get(t.symbol.toLowerCase()) ?? 0) + 1);
  const tokens = b.tokens
    .map<Step>((t) => {
      const isSpam = looksLikeSpam(t.symbol);
      const shared = !isSpam && !!t.symbol && (symbolCount.get(t.symbol.toLowerCase()) ?? 0) > 1;
      const name = shared ? `${t.symbol} ${shortAddress(t.token)}` : cleanSymbol(t.symbol, t.token);
      return {
        id: `t:${t.token}`,
        kind: "token",
        title: `Send all ${name}`,
        detail: isSpam
          ? "Probably a scam airdrop, so unticked."
          : `${t.decimals !== undefined ? `${formatAmount(BigInt(t.balance), t.decimals)} ${t.symbol ?? name}` : `${t.balance} units`}${shared ? `. ${symbolCount.get(t.symbol!.toLowerCase())} tokens share this name and at most one is the real ${t.symbol}. Verify the address.` : ""}`,
        include: !isSpam,
        status: "todo",
        token: { address: t.token, symbol: name, decimals: t.decimals },
      };
    })
    .sort((x, y) => Number(y.include) - Number(x.include));
  const native: Step[] =
    BigInt(b.native) > 0n
      ? [{ id: "native", kind: "native", title: "Send remaining ETH", detail: `About ${formatAmount(BigInt(b.native), 18)} ETH minus gas for this last transfer`, include: true, status: "todo" }]
      : [];
  return [...revokes, ...tokens, ...native];
}

export function ExitTool() {
  const config = useConfig();
  const { address, chainId: walletChain, isConnected, status: accountStatus } = useAccount();
  const tx = useWalletTx();
  const [chainId, setChainId] = useState(8453);
  const [dest, setDest] = useState("");
  const [destAgain, setDestAgain] = useState("");
  const [destCheck, setDestCheck] = useState<{ key: string; isContract: boolean; delegate: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [running, setRunning] = useState(false);
  const [stoppedAt, setStoppedAt] = useState<number | null>(null);
  // Before the first transaction the full destination is shown and its last 4 characters are retyped.
  const [confirming, setConfirming] = useState(false);
  const [tail, setTail] = useState("");
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null);
  const chainTouched = useRef(false);
  const chain = chainById(chainId);

  useEffect(() => {
    if (walletChain && chainById(walletChain) && !chainTouched.current) setChainId(walletChain);
  }, [walletChain]);

  // Reset the plan when the wallet or chain changes, so a plan never runs on the wrong account.
  // (State adjusted during render when the key changes, so the old plan is never shown for the new one.)
  const planKey = `${address ?? ""}:${chainId}`;
  const [planFor, setPlanFor] = useState(planKey);
  if (planFor !== planKey) {
    setPlanFor(planKey);
    setSteps(null);
    setStoppedAt(null);
  }

  const destOk = isDestination(dest);
  const destMatch = destinationsMatch(dest, destAgain);
  const destSelf = destOk && address && dest.trim().toLowerCase() === address.toLowerCase();
  // The contract check answer counts only for the address and chain it was asked for.
  const destKey = `${chainId}:${dest.trim().toLowerCase()}`;
  const destInfo = destCheck && destCheck.key === destKey ? destCheck : null;
  const destDelegateKnown = destInfo?.delegate ? knownContract(destInfo.delegate) : undefined;
  // A destination delegated to unknown code is how sweeper bots catch rescued funds.
  const destBlocked = !!destInfo?.delegate && !destDelegateKnown;

  // Any change to the destination or chain asks for the retype check again.
  const checkKey = `${dest}|${destAgain}|${chainId}`;
  const [checkFor, setCheckFor] = useState(checkKey);
  if (checkFor !== checkKey) {
    setCheckFor(checkKey);
    setConfirming(false);
    setTail("");
    setConfirmedFor(null);
  }

  useEffect(() => {
    if (!destOk) return;
    const key = `${chainId}:${dest.trim().toLowerCase()}`;
    let live = true;
    api<{ isContract: boolean; delegate?: string | null }>(`/api/contract?chain=${chainId}&address=${dest.trim()}`)
      .then((r) => live && setDestCheck({ key, isContract: r.isContract, delegate: r.delegate ?? null }))
      // If the check itself fails, don't block an emergency exit; the address was still typed twice.
      .catch(() => live && setDestCheck({ key, isContract: false, delegate: null }));
    return () => {
      live = false;
    };
  }, [dest, destOk, chainId]);

  async function scan() {
    if (!address) return;
    setLoading(true);
    setError(null);
    setSteps(null);
    try {
      const [h, b] = await Promise.all([api<HealthResponse>(`/api/approvals?chain=${chainId}&address=${address}`), api<Balances>(`/api/balances?chain=${chainId}&address=${address}`)]);
      setSteps(buildPlan(h, b));
      setUnreadable((h.unreadable ?? 0) + (b.unreadable ?? 0));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  const patch = (i: number, p: Partial<Step>) => setSteps((s) => s && s.map((x, j) => (j === i ? { ...x, ...p } : x)));

  async function runStep(s: Step, to: `0x${string}`, owner: `0x${string}`): Promise<`0x${string}` | "skip"> {
    if (s.kind === "revoke") return tx.write(chainId, revokeCall(s.approval!) as never);
    if (s.kind === "token") {
      const bal = await readContract(config, { address: s.token!.address as `0x${string}`, abi: erc20Abi, functionName: "balanceOf", args: [owner], chainId: chainId as never });
      if (bal === 0n) return "skip";
      return tx.write(chainId, { address: s.token!.address as `0x${string}`, abi: erc20Abi, functionName: "transfer", args: [to, bal] });
    }
    const [bal, fees] = await Promise.all([getBalance(config, { address: owner, chainId: chainId as never }), estimateFeesPerGas(config, { chainId: chainId as never })]);
    const perGas = fees.maxFeePerGas ?? fees.gasPrice ?? 0n;
    // 21k gas at twice the current max fee, plus a small cushion for the L1 data fee on rollups.
    const reserve = perGas * 21_000n * 2n + (chainId === 1 ? 0n : 20_000_000_000_000n);
    const value = bal.value - reserve;
    if (value <= 0n) return "skip";
    return tx.send(chainId, to, value);
  }

  async function execute(from = 0, confirmed = confirmedFor) {
    if (!steps || !address || !destMatch || destSelf || destBlocked) return;
    // The retype check must have been passed for this exact destination.
    if (confirmed !== dest.trim().toLowerCase()) return;
    const to = dest.trim() as `0x${string}`;
    setRunning(true);
    setStoppedAt(null);
    for (let i = from; i < steps.length; i++) {
      const s = steps[i]!;
      if (!s.include || s.status === "done" || s.status === "skipped") continue;
      patch(i, { status: "wallet", error: undefined });
      try {
        const r = await runStep(s, to, address);
        if (r === "skip") {
          patch(i, { status: "skipped", error: s.kind === "native" ? "Not enough ETH left after gas." : "Balance is now zero." });
          continue;
        }
        patch(i, { status: "pending", hash: r });
        await tx.wait(r, chainId);
        patch(i, { status: "done" });
      } catch (e) {
        patch(i, { status: "failed", error: walletError(e) });
        setStoppedAt(i);
        setRunning(false);
        return;
      }
    }
    setRunning(false);
  }

  const included = steps?.filter((s) => s.include) ?? [];
  const leftOut = (steps?.length ?? 0) - included.length;
  const finished = steps ? included.every((s) => s.status === "done" || s.status === "skipped") && included.length > 0 : false;
  const canRun = !!steps && !running && destMatch && !destSelf && !destBlocked && destInfo !== null && included.length > 0 && !finished;
  const nftNote = useMemo(() => steps?.some((s) => s.include && s.approval && s.approval.kind !== "erc20" && s.approval.kind !== "permit2"), [steps]);

  if (accountStatus === "reconnecting") {
    return <div className="h-40 max-w-xl animate-pulse rounded-[var(--radius-card)] border border-line bg-raised" aria-busy="true" aria-label="Checking wallet connection" />;
  }
  if (!isConnected || !address) {
    return (
      <div className="max-w-xl rounded-[var(--radius-card)] border border-line bg-raised p-6">
        <p className="font-semibold text-text">Connect the wallet you no longer trust</p>
        <p className="mt-2 text-sm leading-6 text-muted">
          On the chain you choose, Morblet reads what that wallet has approved and holds, then builds the plan: approvals closed, tokens moved, ETH last, all to an address you type by hand.
        </p>
        <p className="mt-2 text-sm leading-6 text-muted">Each transaction waits for your confirmation in your own wallet, and you can halt between any two steps.</p>
        <div className="mt-5">
          <ConnectButton />
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="min-w-0 space-y-5">
        <div>
          <Label>Chain</Label>
          <ChainPicker
            value={chainId}
            onChange={(id) => {
              chainTouched.current = true;
              setChainId(id);
            }}
          />
        </div>
        <div>
          <Label htmlFor="dest" hint="A wallet you control that was never exposed">
            Safe destination
          </Label>
          <input id="dest" className={`${inputClass} font-mono`} placeholder="0x…" value={dest} onChange={(e) => setDest(e.target.value)} spellCheck={false} autoComplete="off" disabled={running} />
          {dest && !destOk && <p className="mt-1.5 text-sm text-danger">Not a valid address.</p>}
          {destSelf && <p className="mt-1.5 text-sm text-danger">That is the same wallet you are trying to leave.</p>}
          {destInfo?.isContract && <p className="mt-1.5 text-sm text-warning">That address is a contract. Go ahead only if it is your own Safe or smart wallet on {chain?.name}.</p>}
          {destInfo?.delegate && destDelegateKnown && (
            <p className="mt-1.5 text-sm text-warning">This wallet runs {destDelegateKnown.label} code (EIP-7702). Only continue if you set that up yourself.</p>
          )}
          {destBlocked && (
            <p className="mt-1.5 text-sm text-danger">This wallet runs unknown EIP-7702 code ({shortAddress(destInfo!.delegate!)}). Funds sent here can be swept straight out. Use another wallet.</p>
          )}
        </div>
        <div>
          <Label htmlFor="dest2">Type it again</Label>
          <input
            id="dest2"
            className={`${inputClass} font-mono`}
            placeholder="Type, don't paste"
            value={destAgain}
            onChange={(e) => setDestAgain(e.target.value)}
            onPaste={(e) => e.preventDefault()}
            spellCheck={false}
            autoComplete="off"
            disabled={running}
          />
          {destAgain && destOk && !destMatch && <p className="mt-1.5 text-sm text-danger">Doesn&apos;t match.</p>}
          {destMatch && !destSelf && <p className="mt-1.5 text-sm text-clear">Matches.</p>}
        </div>
        <Button variant="secondary" onClick={scan} loading={loading} disabled={running} className="w-full sm:w-auto">
          {steps ? "Rebuild plan" : "Find what to move"}
        </Button>
        <p className="text-sm text-faint">
          Moving funds out of <span className="font-mono text-muted">{shortAddress(address)}</span> on {chain?.name}. Revokes run first so nothing can be pulled while funds move. ETH goes last because it pays the gas.
        </p>
      </div>

      <div aria-live="polite" className="min-w-0 space-y-4">
        {loading && (
          <div className="space-y-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        )}
        {error && <ErrorBox onRetry={scan}>{error}</ErrorBox>}
        {steps && steps.length === 0 && <p className="rounded-[var(--radius-card)] border border-line bg-raised px-4 py-6 text-sm text-muted">No approvals or balances found on {chain?.name}. Try another chain.</p>}
        {steps && steps.length > 0 && (
          <>
            <ol className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-raised">
              {steps.map((s, i) => (
                <li key={s.id} className={`flex items-start gap-3 px-4 py-3 ${!s.include ? "opacity-50" : ""}`}>
                  <StatusIcon status={s.status} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-text">{s.title}</p>
                    <p className="text-xs text-faint">{s.detail}</p>
                    {s.error && <p className={`mt-1 text-xs ${s.status === "skipped" ? "text-faint" : "text-danger"}`}>{s.error}</p>}
                    {s.hash && chain && (
                      <a href={explorerTx(chain, s.hash)} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1 text-xs text-faint hover:text-text">
                        View transaction <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                  </div>
                  {s.status === "todo" && (
                    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted">
                      <input type="checkbox" checked={s.include} disabled={running} onChange={(e) => patch(i, { include: e.target.checked })} className="accent-[var(--accent)]" />
                      Include
                    </label>
                  )}
                </li>
              ))}
            </ol>
            {unreadable > 0 && <p className="rounded-[var(--radius-ctl)] border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-text">{unreadable} item{unreadable === 1 ? "" : "s"} could not be read from the chain and {unreadable === 1 ? "is" : "are"} absent from the plan. Build it again to add {unreadable === 1 ? "it" : "them"}.</p>}
            {nftNote && <p className="text-sm text-faint">NFTs stay where they are; their approvals get closed, and you can send them yourself later.</p>}
            {finished ? (
              <div className="flex items-start gap-3 rounded-[var(--radius-card)] border border-clear/40 bg-clear-bg px-4 py-3 text-sm">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-clear" aria-hidden />
                <span className="text-text">{leftOut > 0 ? `Finished, with ${leftOut} step${leftOut === 1 ? "" : "s"} skipped and never sent. Look at the destination wallet.` : "Finished. Look at the destination wallet, and retire this one for good: assume its key or seed is out."}</span>
              </div>
            ) : stoppedAt !== null ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void execute(stoppedAt)}>Retry this step</Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    patch(stoppedAt, { status: "skipped", error: "Skipped." });
                    void execute(stoppedAt + 1);
                  }}
                >
                  Skip and continue
                </Button>
              </div>
            ) : confirming && destMatch ? (
              <DestinationCheck
                address={dest.trim()}
                chainName={chain?.name ?? ""}
                count={included.length}
                tail={tail}
                onTail={setTail}
                onBack={() => {
                  setConfirming(false);
                  setTail("");
                }}
                onConfirm={() => {
                  if (!tailConfirmed(dest, tail)) return;
                  const confirmed = dest.trim().toLowerCase();
                  setConfirmedFor(confirmed);
                  setConfirming(false);
                  void execute(0, confirmed);
                }}
              />
            ) : (
              <div className="space-y-2">
                <Button
                  variant="danger"
                  className="w-full sm:w-auto"
                  disabled={!canRun}
                  loading={running}
                  onClick={() => (confirmedFor === dest.trim().toLowerCase() ? void execute() : setConfirming(true))}
                >
                  <AlertOctagon className="size-4" aria-hidden />
                  {confirmedFor === dest.trim().toLowerCase() ? "Continue" : "Check destination"}: {included.length} transaction{included.length === 1 ? "" : "s"} to {destMatch ? shortAddress(dest.trim()) : "…"}
                </Button>
                {!destMatch && <p className="text-xs text-faint">Type the destination a second time to begin.</p>}
                <p className="text-xs text-faint">You confirm each one in your wallet. Gas kept back at the end: {chainId === 1 ? "twice the current fee" : `twice the current fee plus ${formatEther(20_000_000_000_000n)} ETH`}.</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DestinationCheck({
  address,
  chainName,
  count,
  tail,
  onTail,
  onBack,
  onConfirm,
}: {
  address: string;
  chainName: string;
  count: number;
  tail: string;
  onTail: (v: string) => void;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const ok = tailConfirmed(address, tail);
  const wrong = tail.trim().length === 4 && !ok;
  return (
    <section aria-labelledby="dest-check" className="rounded-[var(--radius-card)] border border-line-strong bg-raised p-4 sm:p-5">
      <p id="dest-check" className="font-semibold text-text">
        Check where {count === 1 ? "this transaction goes" : `these ${count} transactions go`}
      </p>
      <p className="mt-1 text-sm leading-6 text-muted">The tokens and ETH in this plan go to this address on {chainName}. Compare it with the wallet you control, group by group.</p>
      <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.14em] text-faint">Destination</p>
      <p data-testid="dest-full" className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1 break-all font-mono text-[15px] leading-7 text-text">
        <span className="text-faint">0x</span>
        {addressGroups(address).map((g, i, all) => (
          <span key={i} className={i === all.length - 1 ? "border-b-2 border-accent text-accent-strong" : undefined}>
            {g}
          </span>
        ))}
      </p>
      <label htmlFor="dest-tail" className="mt-5 block text-sm font-medium text-text">
        Type the last 4 characters
      </label>
      <div className="mt-1.5 w-40">
        <input
          id="dest-tail"
          className={`${inputClass} font-mono tracking-[0.3em]`}
          maxLength={4}
          inputMode="text"
          value={tail}
          onChange={(e) => onTail(e.target.value)}
          onPaste={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && ok) onConfirm();
          }}
          spellCheck={false}
          autoComplete="off"
          autoFocus
          aria-describedby="dest-tail-note"
          aria-invalid={wrong || undefined}
        />
      </div>
      <p id="dest-tail-note" className={`mt-1.5 text-xs ${wrong ? "text-danger" : "text-faint"}`}>
        {wrong ? "Those are not the final 4 characters. Look at the address again." : "Upper or lower case both work. Type, do not paste."}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="danger" disabled={!ok} onClick={onConfirm}>
          <AlertOctagon className="size-4" aria-hidden />
          Send to this address
        </Button>
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          Change destination
        </Button>
      </div>
    </section>
  );
}

function StatusIcon({ status }: { status: StepStatus }) {
  const cls = "mt-0.5 size-4 shrink-0";
  if (status === "wallet" || status === "pending") return <Loader2 className={`${cls} animate-spin text-accent`} aria-label={status === "wallet" ? "Confirm in wallet" : "Confirming"} />;
  if (status === "done") return <CheckCircle2 className={`${cls} text-clear`} aria-label="Done" />;
  if (status === "failed") return <XCircle className={`${cls} text-danger`} aria-label="Failed" />;
  if (status === "skipped") return <MinusCircle className={`${cls} text-faint`} aria-label="Skipped" />;
  return <Circle className={`${cls} text-line-strong`} aria-label="Waiting" />;
}
