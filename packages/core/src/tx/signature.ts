import { hashTypedData, hexToString, isAddress, isHex, type Hex, type TypedDataDefinition } from "viem";
import { knownContract } from "../known";
import { verdictOf, type Flag, type Verdict } from "../types";
import { formatDuration, isUnlimited, shortAddress, toBigInt } from "../util/format";
import { decodeCall, allFlags, hexValue, type DecodedCall } from "./calldata";

export type InputKind = "calldata" | "transaction" | "typed-data" | "authorization" | "message" | "hash" | "unknown";

export interface Explanation {
  kind: InputKind;
  title: string;
  summary: string;
  points: string[];
  flags: Flag[];
  verdict: Verdict;
  call?: DecodedCall;
  hash?: Hex;
  chainId?: number;
  counterparties: { role: string; address: string }[];
  /** Raw fields worth showing in a table. */
  fields: { label: string; value: string }[];
}

const YEAR = 365 * 86400;

function who(a: unknown, chainId?: number): string {
  const s = String(a ?? "");
  const k = knownContract(s, chainId);
  return k ? `${k.label} (${shortAddress(s)})` : shortAddress(s);
}

function expiryFlag(seconds: bigint | null, nowSec: number, label: string): Flag | null {
  if (seconds === null) return null;
  if (seconds === 0n) return null;
  const left = Number(seconds) - nowSec;
  if (isUnlimited(seconds, 48) || left > 5 * YEAR) {
    return { id: "no-expiry", severity: "warning", title: `${label} never ends`, detail: "This signature stays usable for years. A short expiry limits the damage if it leaks." };
  }
  if (left < 0) return { id: "expired", severity: "info", title: `${label} has passed`, detail: "This signature can no longer be used." };
  return null;
}

function finish(e: Omit<Explanation, "verdict">): Explanation {
  return { ...e, verdict: verdictOf(e.flags) };
}

function stringify(v: unknown): string {
  return typeof v === "object" ? JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)) : String(v);
}

interface TypedDataInput {
  domain?: Record<string, unknown>;
  types: Record<string, { name: string; type: string }[]>;
  primaryType: string;
  message: Record<string, unknown>;
}

export function explainTypedData(td: TypedDataInput, nowSec = Math.floor(Date.now() / 1000)): Explanation {
  const flags: Flag[] = [];
  const points: string[] = [];
  const cps: { role: string; address: string }[] = [];
  const domain = td.domain ?? {};
  const chainId = toBigInt(domain.chainId);
  const cid = chainId === null ? undefined : Number(chainId);
  const verifying = typeof domain.verifyingContract === "string" ? domain.verifyingContract : undefined;
  const m = td.message ?? {};
  let title = `${td.primaryType} signature`;
  let summary = `Signs a ${td.primaryType} message${domain.name ? ` for ${String(domain.name)}` : ""}.`;

  let hash: Hex | undefined;
  try {
    const types = { ...td.types };
    delete (types as Record<string, unknown>).EIP712Domain;
    hash = hashTypedData({ domain: domain as TypedDataDefinition["domain"], types, primaryType: td.primaryType, message: m } as unknown as TypedDataDefinition);
  } catch {
    flags.push({ id: "malformed", severity: "warning", title: "Malformed typed data", detail: "The fields don't match their types. A wallet would reject or misread this." });
  }

  const pt = td.primaryType;
  if (pt === "Permit" && "spender" in m && "value" in m) {
    const value = toBigInt(m.value) ?? 0n;
    title = "Token permit";
    summary = `Lets ${who(m.spender, cid)} spend ${isUnlimited(value) ? "an unlimited amount" : `${value.toString()} base units`} of ${String(domain.name ?? "a token")} from your wallet, without a transaction.`;
    cps.push({ role: "spender", address: String(m.spender) });
    points.push("Anyone holding this signature can submit it, and gas is not needed from you.");
    if (isUnlimited(value)) flags.push({ id: "unlimited-approval", severity: "warning", title: "Unlimited amount", detail: "The spender can take any amount of this token." });
    const f = expiryFlag(toBigInt(m.deadline), nowSec, "Deadline");
    if (f) flags.push(f);
    if (!knownContract(String(m.spender), cid)) flags.push({ id: "unknown-spender", severity: "danger", title: "Unknown spender", detail: "Off-chain permits to unknown addresses are the most common signature drain." });
  } else if (pt === "PermitSingle" || pt === "PermitBatch") {
    const details = (pt === "PermitSingle" ? [m.details] : (m.details as unknown[])) as Record<string, unknown>[];
    title = "Permit2 approval";
    const anyUnlimited = details.some((d) => isUnlimited(toBigInt(d?.amount) ?? 0n, 160));
    const what = details.length === 1 ? `token ${shortAddress(String(details[0]?.token))}` : `${details.length} different tokens`;
    summary = `Lets ${who(m.spender, cid)} take ${anyUnlimited ? "unlimited amounts of " : ""}${what} from your wallet through Permit2.`;
    cps.push({ role: "spender", address: String(m.spender) });
    for (const d of details ?? []) {
      const amt = toBigInt(d?.amount) ?? 0n;
      points.push(`${shortAddress(String(d?.token))}: ${isUnlimited(amt, 160) ? "unlimited" : `${amt.toString()} base units`}`);
      if (isUnlimited(amt, 160)) flags.push({ id: "unlimited-approval", severity: "warning", title: "Unlimited amount", detail: `Token ${shortAddress(String(d?.token))} can be taken in any amount.` });
      const f = expiryFlag(toBigInt(d?.expiration), nowSec, "Approval");
      if (f) flags.push(f);
    }
    if (!knownContract(String(m.spender), cid)) flags.push({ id: "unknown-spender", severity: "danger", title: "Unknown spender", detail: "Permit2 signatures to unknown addresses are a common drain." });
  } else if (pt === "PermitTransferFrom" || pt === "PermitBatchTransferFrom" || pt === "PermitWitnessTransferFrom" || pt === "PermitBatchWitnessTransferFrom") {
    const permitted = (Array.isArray(m.permitted) ? m.permitted : [m.permitted]) as Record<string, unknown>[];
    title = "Permit2 one-time transfer";
    summary = `Lets ${who(m.spender, cid)} take ${permitted.length} token amount${permitted.length === 1 ? "" : "s"} from your wallet once.`;
    cps.push({ role: "spender", address: String(m.spender) });
    for (const p of permitted) {
      const amt = toBigInt(p?.amount) ?? 0n;
      points.push(`${shortAddress(String(p?.token))}: ${isUnlimited(amt) ? "unlimited" : `${amt.toString()} base units`}`);
    }
    const f = expiryFlag(toBigInt(m.deadline), nowSec, "Deadline");
    if (f) flags.push(f);
    if (!knownContract(String(m.spender), cid)) flags.push({ id: "unknown-spender", severity: "danger", title: "Unknown spender", detail: "An unknown address can pull these tokens." });
  } else if (pt === "OrderComponents" || pt === "Order") {
    title = "Marketplace listing";
    const offer = (m.offer as Record<string, unknown>[]) ?? [];
    const consideration = (m.consideration as Record<string, unknown>[]) ?? [];
    const offerer = String(m.offerer ?? m.maker ?? "");
    const toYou = consideration.filter((c) => String(c?.recipient ?? "").toLowerCase() === offerer.toLowerCase());
    const youGet = toYou.reduce((s, c) => s + (toBigInt(c?.startAmount ?? c?.endAmount) ?? 0n), 0n);
    summary = `Lists ${offer.length} item${offer.length === 1 ? "" : "s"} for sale. You receive ${toYou.length ? `${youGet.toString()} base units` : "nothing"}.`;
    for (const c of consideration) {
      const r = String(c?.recipient ?? "");
      if (r) cps.push({ role: "receives payment", address: r });
      points.push(`${shortAddress(r)} receives ${String(c?.startAmount ?? "?")} of ${shortAddress(String(c?.token ?? "native"))}`);
    }
    if (!toYou.length || youGet === 0n) {
      flags.push({ id: "free-listing", severity: "danger", title: "You get nothing back", detail: "This order gives your items away for zero. Fake listings like this drain NFT wallets." });
    }
    const f = expiryFlag(toBigInt(m.endTime), nowSec, "Listing");
    if (f) flags.push(f);
  } else if (pt === "SafeTx") {
    title = "Safe transaction";
    const call = decodeCall({ data: (isHex(m.data) ? m.data : "0x") as Hex, to: String(m.to), value: toBigInt(m.value) ?? 0n, chainId: cid });
    summary = call.summary;
    flags.push(...allFlags(call));
    if (Number(m.operation) === 1) flags.push({ id: "delegatecall", severity: "danger", title: "Delegate call", detail: "The Safe runs another contract's code with full control." });
    points.push(`Safe ${shortAddress(verifying ?? "")}, nonce ${String(m.nonce)}`);
    if (String(m.gasToken ?? "").toLowerCase() !== "0x0000000000000000000000000000000000000000" || String(m.refundReceiver ?? "").toLowerCase() !== "0x0000000000000000000000000000000000000000") {
      flags.push({ id: "gas-refund", severity: "warning", title: "Gas refund set", detail: "Gas token or refund receiver is not empty, so the Safe pays someone back for gas." });
    }
  } else {
    // Generic typed data: look for fields that grant power.
    for (const [k, v] of Object.entries(m)) {
      if (/spender|operator|delegate|recipient|to$/i.test(k) && typeof v === "string" && isAddress(v)) cps.push({ role: k, address: v });
      if (/amount|value|allowance/i.test(k)) {
        const n = toBigInt(v);
        if (n !== null && isUnlimited(n)) flags.push({ id: "unlimited-approval", severity: "warning", title: `Unlimited ${k}`, detail: "A field is set to the maximum number." });
      }
    }
    if (!domain.name && !verifying) flags.push({ id: "no-domain", severity: "warning", title: "No app named", detail: "The signature doesn't say which app or contract it is for." });
  }

  if (verifying) {
    const k = knownContract(verifying, cid);
    points.unshift(`Contract: ${k ? k.label : shortAddress(verifying)}${cid ? ` on chain ${cid}` : ""}`);
  }
  if (chainId === null && pt !== "SafeTx") flags.push({ id: "no-chain", severity: "info", title: "No chain id", detail: "The signature may be valid on more than one chain." });

  const fields = Object.entries(m).map(([k, v]) => ({ label: k, value: stringify(v) }));
  return finish({ kind: "typed-data", title, summary, points, flags, hash, chainId: cid, counterparties: cps, fields });
}

export function explainAuthorization(auth: Record<string, unknown>): Explanation {
  const address = String(auth.address ?? auth.contractAddress ?? "");
  const chainId = toBigInt(auth.chainId);
  const k = knownContract(address);
  const flags: Flag[] = [];
  flags.push(
    k
      ? { id: "delegation", severity: "warning", title: "Smart-account upgrade", detail: `Your wallet will run ${k.label} code. Only do this from your wallet's own settings.` }
      : { id: "delegation-unknown", severity: "danger", title: "Hands your wallet to unknown code", detail: "After this, the delegate contract can move everything in your wallet. Drainers use this since EIP-7702." },
  );
  if (chainId === 0n) flags.push({ id: "all-chains", severity: "danger", title: "Valid on every chain", detail: "Chain id 0 lets this signature be used on all EVM chains at once." });
  return finish({
    kind: "authorization",
    title: "EIP-7702 delegation",
    summary: `Turns your wallet into a smart account that runs code at ${who(address)}.`,
    points: [`Delegate: ${address}`, `Chain: ${chainId === 0n ? "all chains" : String(chainId ?? "?")}`, `Nonce: ${String(auth.nonce ?? "?")}`],
    flags,
    chainId: chainId && chainId > 0n ? Number(chainId) : undefined,
    counterparties: address ? [{ role: "delegate", address }] : [],
    fields: Object.entries(auth).map(([key, v]) => ({ label: key, value: stringify(v) })),
  });
}

export function explainMessage(raw: string): Explanation {
  let text = raw;
  if (isHex(raw) && raw.length > 2) {
    try {
      const decoded = hexToString(raw as Hex);
      if (/^[\x09\x0a\x0d\x20-\x7e -￿]*$/.test(decoded)) text = decoded;
    } catch {
      /* keep raw */
    }
  }
  const flags: Flag[] = [];
  const siwe = /^(\S+) wants you to sign in with your Ethereum account:\n(0x[a-fA-F0-9]{40})/.exec(text);
  const points: string[] = [];
  let title = "Plain message";
  let summary = "Signs a text message. This alone can't move funds.";
  if (siwe) {
    title = "Sign-in request";
    summary = `Signs you in to ${siwe[1]}.`;
    points.push(`Only sign if you are on ${siwe[1]} right now.`);
  }
  if (/(transfer|approve|withdraw|claim all|authorize|permit)/i.test(text) && !siwe) {
    flags.push({ id: "action-words", severity: "info", title: "Mentions an action", detail: "A message can't move funds by itself, but check what the site does with it." });
  }
  return finish({ kind: "message", title, summary, points, flags, counterparties: [], fields: [{ label: "message", value: text }] });
}

export function explainHash(h: Hex): Explanation {
  return finish({
    kind: "hash",
    title: "Blind signature",
    summary: "Signs a raw 32-byte hash. You can't see what it approves.",
    points: ["A raw hash can be a transaction, a permit or an order. Wallets that show only a hash give you no way to check."],
    flags: [{ id: "blind-sign", severity: "danger", title: "Blind signing", detail: "Don't sign raw hashes unless you created them yourself, for example in Safe Verifier." }],
    hash: h,
    counterparties: [],
    fields: [{ label: "hash", value: h }],
  });
}

const CALL_TITLES: Record<string, string> = {
  approve: "Token approval",
  increaseAllowance: "Raise an approval",
  decreaseAllowance: "Lower an approval",
  transfer: "Token transfer",
  transferFrom: "Token transfer",
  safeTransferFrom: "NFT transfer",
  setApprovalForAll: "Collection approval",
  permit: "Permit submission",
  lockdown: "Permit2 lockdown",
  invalidateNonces: "Permit2 nonce reset",
  multicall: "Batch of calls",
  aggregate: "Batch of calls",
  aggregate3: "Batch of calls",
  tryAggregate: "Batch of calls",
  execTransaction: "Safe transaction",
  multiSend: "Safe batch",
  deposit: "Deposit",
  withdraw: "Withdrawal",
  transferOwnership: "Ownership transfer",
  renounceOwnership: "Ownership renounced",
  upgradeTo: "Contract upgrade",
  upgradeToAndCall: "Contract upgrade",
};

function explainCall(call: DecodedCall, kind: InputKind, chainId?: number): Explanation {
  return finish({
    kind,
    title: call.functionName ? (CALL_TITLES[call.functionName] ?? `Calls ${call.functionName}()`) : "Unknown contract call",
    summary: call.summary,
    points: call.nested.map((n, i) => `${i + 1}. ${n.summary}`),
    flags: allFlags(call),
    call,
    chainId,
    counterparties: [call, ...call.nested].flatMap((c) => c.counterparties),
    fields: call.args.map((x) => ({ label: `${x.name} (${x.type})`, value: x.value })),
  });
}

export interface ExplainOptions {
  to?: string;
  value?: bigint;
  chainId?: number;
  signatures?: Record<string, string[]>;
  token?: { symbol?: string; decimals?: number };
  nowSec?: number;
}

/** Detects what was pasted and explains it. */
export function explain(input: string, opts: ExplainOptions = {}): Explanation {
  const raw = input.trim();
  if (!raw) {
    return finish({ kind: "unknown", title: "Nothing to read", summary: "Paste calldata, typed data or a message.", points: [], flags: [], counterparties: [], fields: [] });
  }
  if (raw.startsWith("{") || raw.startsWith("[")) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return finish({ kind: "unknown", title: "Invalid JSON", summary: "This looks like JSON but doesn't parse.", points: [], flags: [{ id: "bad-json", severity: "warning", title: "Invalid JSON", detail: "Copy the full request again." }], counterparties: [], fields: [] });
    }
    // eth_signTypedData_v4 params: [address, typedData]
    if (Array.isArray(json)) {
      const td = json.find((x) => (typeof x === "string" && x.trim().startsWith("{")) || (x && typeof x === "object"));
      if (typeof td === "string") return explain(td, opts);
      json = td;
    }
    const obj = (json ?? {}) as Record<string, unknown>;
    if (obj.types && obj.primaryType && obj.message) return explainTypedData(obj as unknown as TypedDataInput, opts.nowSec);
    if ((obj.address || obj.contractAddress) && "chainId" in obj && "nonce" in obj && !obj.data && !obj.input) return explainAuthorization(obj);
    const data = (obj.data ?? obj.input) as string | undefined;
    if (typeof data === "string" || typeof obj.to === "string") {
      const chainId = toBigInt(obj.chainId);
      const cid = chainId === null ? opts.chainId : Number(chainId);
      const call = decodeCall({
        data: (typeof data === "string" ? data : "0x") as Hex,
        to: typeof obj.to === "string" ? obj.to : opts.to,
        value: hexValue(typeof obj.value === "string" ? obj.value : undefined) ?? opts.value,
        chainId: cid,
        signatures: opts.signatures,
        token: opts.token,
      });
      const e = explainCall(call, "transaction", cid);
      if (Array.isArray(obj.authorizationList) && obj.authorizationList.length) {
        const a = explainAuthorization(obj.authorizationList[0] as Record<string, unknown>);
        e.flags.push(...a.flags);
        e.points.push(a.summary);
        e.verdict = verdictOf(e.flags);
      }
      return e;
    }
    return finish({ kind: "unknown", title: "Unknown format", summary: "Morblet doesn't recognise this JSON.", points: [], flags: [], counterparties: [], fields: Object.entries(obj).map(([k, v]) => ({ label: k, value: stringify(v) })) });
  }
  if (/^0x[0-9a-fA-F]*$/.test(raw)) {
    if (raw.length === 66) return explainHash(raw as Hex);
    if (raw.length >= 10) {
      const call = decodeCall({ data: raw as Hex, to: opts.to, value: opts.value, chainId: opts.chainId, signatures: opts.signatures, token: opts.token });
      // personal_sign sends text as hex; if it isn't a known call and reads as text, treat it as a message.
      if (!call.functionName && raw.length % 2 === 0) {
        try {
          const text = hexToString(raw as Hex);
          if (/^[\x09\x0a\x0d\x20-\x7e]+$/.test(text)) return explainMessage(raw);
        } catch {
          /* not text */
        }
      }
      return explainCall(call, "calldata", opts.chainId);
    }
  }
  return explainMessage(raw);
}
