import { createPublicClient, createWalletClient, fallback, http, isAddress, isHex, type Hex, type TypedDataDefinition } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chainById, explorerTx, evaluateSignature, evaluateTx, formatAmount, type PolicyResult, type TxRequest } from "@morblet/core";
import { env } from "./env";
import { addSpend, audit, createPending, readPending, readPolicy, readSpend, releaseSpend, savePending, unlockVault, vaultAddress, withLock, type PendingRequest } from "./store";

export function rpcUrls(chainId: number): string[] {
  const custom = env(`RPC_${chainId}`);
  const chain = chainById(chainId);
  const urls = [...(custom ? custom.split(",").map((s) => s.trim()).filter(Boolean) : []), ...(chain?.publicRpcs ?? [])];
  if (!urls.length) throw new Error(`No RPC for chain ${chainId}. Set MORBLET_RPC_${chainId}.`);
  return urls;
}

function transport(chainId: number) {
  return fallback(rpcUrls(chainId).map((u) => http(u, { retryCount: 0, timeout: 15_000 })), { retryCount: 1 });
}

function viemChain(chainId: number) {
  const c = chainById(chainId);
  if (c) return c.viem;
  return { id: chainId, name: `Chain ${chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: rpcUrls(chainId) } } };
}

export function password(): string {
  const pw = env("VAULT_PASSWORD");
  if (!pw) throw new Error("MORBLET_VAULT_PASSWORD is not set, so the vault can't be opened.");
  return pw;
}

export interface TxArgs {
  chainId: number;
  to: string;
  value?: string;
  data?: string;
}

export function parseTx(args: TxArgs): TxRequest {
  if (!Number.isInteger(args.chainId) || args.chainId <= 0) throw new Error("chainId must be a positive integer.");
  if (!isAddress(args.to, { strict: false })) throw new Error("to must be a 0x address.");
  const data = (args.data ?? "0x") as Hex;
  if (!isHex(data) || data.length % 2 !== 0) throw new Error("data must be 0x-prefixed hex.");
  let value = 0n;
  if (args.value !== undefined && args.value !== "") {
    if (!/^(0x[0-9a-fA-F]+|\d+)$/.test(args.value)) throw new Error("value must be an integer amount in wei.");
    value = BigInt(args.value);
  }
  return { chainId: args.chainId, to: args.to, value, data };
}

export function check(tx: TxRequest): PolicyResult {
  return evaluateTx(readPolicy(), tx, readSpend());
}

/** Records the spend before anything is signed, so parallel requests see each other. Call inside withLock. */
function reserve(tx: TxRequest): string {
  const now = new Date();
  addSpend(tx.value ?? 0n, now);
  return readSpend(now).day;
}

/**
 * Signs and broadcasts. Only called after the policy allowed it or a human approved it, with the
 * spend already reserved. The reservation is given back only when the transaction surely wasn't sent.
 */
export function broadcast(tx: TxRequest, reservedDay: string): Promise<{ hash: Hex; explorer?: string }> {
  // One at a time, so two sends never pick the same nonce.
  const run = queue.then(() => broadcastNow(tx, reservedDay));
  queue = run.catch(() => undefined);
  return run;
}

let queue: Promise<unknown> = Promise.resolve();

async function broadcastNow(tx: TxRequest, reservedDay: string): Promise<{ hash: Hex; explorer?: string }> {
  const { wallet, raw } = await prepare(tx).catch((e: unknown) => {
    releaseSpend(tx.value ?? 0n, reservedDay);
    throw e;
  });
  const hash = await wallet.sendRawTransaction({ serializedTransaction: raw });
  const info = chainById(tx.chainId);
  return { hash, explorer: info ? explorerTx(info, hash) : undefined };
}

async function prepare(tx: TxRequest) {
  const account = privateKeyToAccount(unlockVault(password()));
  const chain = viemChain(tx.chainId);
  const pub = createPublicClient({ chain, transport: transport(tx.chainId) });
  const live = await pub.getChainId();
  if (live !== tx.chainId) throw new Error(`RPC is on chain ${live}, expected ${tx.chainId}.`);
  // Simulate first so a reverting call never costs gas.
  await pub.call({ account: account.address, to: tx.to as Hex, data: tx.data, value: tx.value });
  const wallet = createWalletClient({ account, chain, transport: transport(tx.chainId) });
  const req = await wallet.prepareTransactionRequest({ to: tx.to as Hex, data: tx.data, value: tx.value ?? 0n, chain });
  return { wallet, raw: await wallet.signTransaction(req as never) };
}

export async function signMessageNow(message: string): Promise<Hex> {
  const account = privateKeyToAccount(unlockVault(password()));
  return account.signMessage({ message: isHex(message) && message.length > 2 ? { raw: message as Hex } : message });
}

export async function signTypedNow(json: string): Promise<Hex> {
  const account = privateKeyToAccount(unlockVault(password()));
  const td = JSON.parse(json) as TypedDataDefinition & { types: Record<string, unknown> };
  const types = { ...td.types };
  delete types.EIP712Domain;
  return account.signTypedData({ ...td, types } as TypedDataDefinition);
}

export type Outcome =
  | { status: "sent"; hash: string; explorer?: string; summary: string }
  | { status: "signed"; signature: string; summary: string }
  | { status: "needs_approval"; id: string; summary: string; reasons: string[] }
  | { status: "denied"; summary: string; reasons: string[] };

export async function requestTx(args: TxArgs, reason: string): Promise<Outcome> {
  const tx = parseTx(args);
  const { r, day } = withLock(() => {
    const r = check(tx);
    return { r, day: r.decision === "allow" ? reserve(tx) : "" };
  });
  const summary = r.call?.summary ?? "Transaction";
  audit({ type: "tx", decision: r.decision, chainId: tx.chainId, to: tx.to, value: tx.value?.toString(), reason, reasons: r.reasons });
  if (r.decision === "deny") return { status: "denied", summary, reasons: r.reasons };
  if (r.decision === "ask") {
    const p = createPending("transaction", { chainId: tx.chainId, to: tx.to, value: (tx.value ?? 0n).toString(), data: tx.data ?? "0x", reason }, r.reasons, summary);
    return { status: "needs_approval", id: p.id, summary, reasons: r.reasons };
  }
  const sent = await broadcast(tx, day);
  audit({ type: "sent", hash: sent.hash, chainId: tx.chainId });
  return { status: "sent", hash: sent.hash, explorer: sent.explorer, summary };
}

export async function requestSignature(kind: "message" | "typed-data", payload: string, reason: string): Promise<Outcome> {
  const r = evaluateSignature(readPolicy(), payload);
  const summary = r.explanation?.summary ?? "Signature";
  audit({ type: kind, decision: r.decision, reason, reasons: r.reasons });
  if (r.decision === "deny") return { status: "denied", summary, reasons: r.reasons };
  if (r.decision === "ask") {
    const p = createPending(kind, kind === "message" ? { message: payload, reason } : { typedData: payload, reason }, r.reasons, summary);
    return { status: "needs_approval", id: p.id, summary, reasons: r.reasons };
  }
  const signature = kind === "message" ? await signMessageNow(payload) : await signTypedNow(payload);
  return { status: "signed", signature, summary };
}

function claim(id: string, status: "signing" | "rejected"): PendingRequest {
  return withLock(() => {
    const item = readPending(id);
    if (item.status !== "pending") throw new Error(`Request ${id} is ${item.status}.`);
    item.status = status;
    savePending(item);
    return item;
  });
}

/** Runs a pending request after a human said yes. */
export async function executePending(id: string): Promise<PendingRequest> {
  // Claimed under the lock, so approving twice at once can't sign twice.
  const item = claim(id, "signing");
  try {
    if (item.kind === "transaction") {
      const q = item.request;
      const tx = parseTx({ chainId: Number(q.chainId), to: String(q.to), value: String(q.value), data: String(q.data) });
      // Re-check hard rules: approval can't override chain or delegation denials.
      const day = withLock(() => {
        const again = check(tx);
        if (again.decision === "deny") throw new Error(again.reasons.join(" "));
        return reserve(tx);
      });
      const sent = await broadcast(tx, day);
      item.result = { hash: sent.hash };
    } else if (item.kind === "message") {
      item.result = { signature: await signMessageNow(String(item.request.message)) };
    } else {
      item.result = { signature: await signTypedNow(String(item.request.typedData)) };
    }
    item.status = "approved";
  } catch (e) {
    item.status = "failed";
    item.result = { error: (e as Error).message };
  }
  savePending(item);
  audit({ type: "approval", id, status: item.status, result: item.result?.hash ?? item.result?.error });
  return item;
}

export function rejectPending(id: string): PendingRequest {
  const item = claim(id, "rejected");
  audit({ type: "approval", id, status: "rejected" });
  return item;
}

export function walletInfo() {
  const policy = readPolicy();
  const spend = readSpend();
  return {
    address: vaultAddress(),
    chains: policy.chains.map((id) => ({ id, name: chainById(id)?.name ?? `Chain ${id}` })),
    limits: {
      perTransaction: `${formatAmount(BigInt(policy.maxNativePerTx), 18)} native coin`,
      perDay: `${formatAmount(BigInt(policy.maxNativePerDay), 18)} native coin`,
      spentToday: `${formatAmount(spend.nativeSpent, 18)} native coin`,
    },
    rules: {
      approvals: policy.approvals,
      unknownContracts: policy.unknownContracts,
      typedSignatures: policy.typedSignatures,
      allowContracts: policy.allowContracts.length,
      allowRecipients: policy.allowRecipients.length,
    },
  };
}
