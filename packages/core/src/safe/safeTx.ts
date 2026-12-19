import { getAddress, hashDomain, hashStruct, hashTypedData, isAddress, isHex, type Hex } from "viem";
import { SAFE_DELEGATECALL_ALLOWED, knownContract } from "../known";
import { verdictOf, type Flag, type Verdict } from "../types";
import { allFlags, decodeCall, type DecodedCall } from "../tx/calldata";

export interface SafeTxInput {
  chainId: number;
  safe: string;
  /** Safe contract version, e.g. "1.3.0" or "1.4.1". */
  version: string;
  to: string;
  value: bigint;
  data: Hex;
  operation: 0 | 1;
  safeTxGas: bigint;
  baseGas: bigint;
  gasPrice: bigint;
  gasToken: string;
  refundReceiver: string;
  nonce: bigint;
}

export interface SafeTxResult {
  domainHash: Hex;
  messageHash: Hex;
  safeTxHash: Hex;
  call: DecodedCall;
  flags: Flag[];
  verdict: Verdict;
}

const ZERO = "0x0000000000000000000000000000000000000000";

export function parseVersion(v: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  if (!m) throw new Error(`Unrecognised Safe version "${v}"`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function atLeast(v: [number, number, number], min: [number, number, number]): boolean {
  for (let i = 0; i < 3; i++) {
    if (v[i]! !== min[i]!) return v[i]! > min[i]!;
  }
  return true;
}

export function safeTypes(version: string) {
  const v = parseVersion(version);
  const gasField = atLeast(v, [1, 0, 0]) ? "baseGas" : "dataGas";
  return {
    SafeTx: [
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
      { name: "data", type: "bytes" },
      { name: "operation", type: "uint8" },
      { name: "safeTxGas", type: "uint256" },
      { name: gasField, type: "uint256" },
      { name: "gasPrice", type: "uint256" },
      { name: "gasToken", type: "address" },
      { name: "refundReceiver", type: "address" },
      { name: "nonce", type: "uint256" },
    ],
  } as const;
}

export function safeDomain(input: Pick<SafeTxInput, "chainId" | "safe" | "version">) {
  const v = parseVersion(input.version);
  const verifyingContract = getAddress(input.safe);
  return atLeast(v, [1, 3, 0]) ? { chainId: input.chainId, verifyingContract } : { verifyingContract };
}

function validate(input: SafeTxInput) {
  for (const [k, a] of [["Safe address", input.safe], ["To", input.to], ["Gas token", input.gasToken], ["Refund receiver", input.refundReceiver]] as const) {
    if (!isAddress(a, { strict: false })) throw new Error(`${k} is not a valid address`);
  }
  if (!isHex(input.data) || input.data.length % 2 !== 0) throw new Error("Data must be 0x-prefixed hex");
  if (input.operation !== 0 && input.operation !== 1) throw new Error("Operation must be 0 (call) or 1 (delegatecall)");
  for (const [k, n] of [["Value", input.value], ["safeTxGas", input.safeTxGas], ["baseGas", input.baseGas], ["gasPrice", input.gasPrice], ["Nonce", input.nonce]] as const) {
    if (n < 0n) throw new Error(`${k} can't be negative`);
  }
}

export function computeSafeTx(input: SafeTxInput): SafeTxResult {
  validate(input);
  const types = safeTypes(input.version);
  const gasField = types.SafeTx[5].name;
  const domain = safeDomain(input);
  const message = {
    to: getAddress(input.to),
    value: input.value,
    data: input.data,
    operation: input.operation,
    safeTxGas: input.safeTxGas,
    [gasField]: input.baseGas,
    gasPrice: input.gasPrice,
    gasToken: getAddress(input.gasToken),
    refundReceiver: getAddress(input.refundReceiver),
    nonce: input.nonce,
  };
  const domainTypes = "chainId" in domain
    ? [{ name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }]
    : [{ name: "verifyingContract", type: "address" }];
  // viem's generics can't follow the version-dependent field name, so the calls are untyped here.
  const anyDomain = hashDomain as unknown as (a: { domain: unknown; types: unknown }) => Hex;
  const anyStruct = hashStruct as unknown as (a: { data: unknown; primaryType: string; types: unknown }) => Hex;
  const anyTyped = hashTypedData as unknown as (a: { domain: unknown; types: unknown; primaryType: string; message: unknown }) => Hex;
  const domainHash = anyDomain({ domain, types: { EIP712Domain: domainTypes, ...types } });
  const messageHash = anyStruct({ data: message, primaryType: "SafeTx", types });
  const safeTxHash = anyTyped({ domain, types, primaryType: "SafeTx", message });

  const call = decodeCall({ data: input.data, to: input.to, value: input.value, chainId: input.chainId });
  const flags: Flag[] = [...allFlags(call)];
  if (input.operation === 1) {
    const allowed = SAFE_DELEGATECALL_ALLOWED.has(input.to.toLowerCase());
    flags.unshift(
      allowed
        ? { id: "delegatecall-multisend", severity: "info", title: "Batch via MultiSend", detail: `${knownContract(input.to)?.label ?? "MultiSend"} runs the steps listed below.` }
        : { id: "delegatecall", severity: "danger", title: "Delegate call to an unknown contract", detail: "The Safe will run this contract's code with full control of its funds and owners. The Bybit hack worked this way." },
    );
  }
  if (input.gasToken.toLowerCase() !== ZERO || input.refundReceiver.toLowerCase() !== ZERO || input.gasPrice > 0n) {
    flags.push({ id: "gas-refund", severity: "warning", title: "Gas refund set", detail: "The Safe will pay gas back to the refund receiver. Usually all three gas fields are zero." });
  }
  if (input.to.toLowerCase() === input.safe.toLowerCase() && input.data !== "0x") {
    flags.push({ id: "self-call", severity: "warning", title: "Changes the Safe itself", detail: "This transaction calls the Safe's own settings." });
  }
  return { domainHash, messageHash, safeTxHash, call, flags, verdict: verdictOf(flags) };
}
