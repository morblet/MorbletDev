import { decodeFunctionData, parseAbi, hexToBigInt, isHex, type Hex } from "viem";
import { knownContract } from "../known";
import type { Flag } from "../types";
import { formatAmount, isUnlimited, shortAddress } from "../util/format";

export const DECODER_ABI = parseAbi([
  "function approve(address spender, uint256 amount)",
  "function increaseAllowance(address spender, uint256 addedValue)",
  "function decreaseAllowance(address spender, uint256 subtractedValue)",
  "function transfer(address to, uint256 amount)",
  "function transferFrom(address from, address to, uint256 amount)",
  "function setApprovalForAll(address operator, bool approved)",
  "function safeTransferFrom(address from, address to, uint256 tokenId)",
  "function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)",
  "function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)",
  "function safeBatchTransferFrom(address from, address to, uint256[] ids, uint256[] amounts, bytes data)",
  "function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "function lockdown((address token, address spender)[] approvals)",
  "function invalidateNonces(address token, address spender, uint48 newNonce)",
  "function multicall(bytes[] data)",
  "function multicall(uint256 deadline, bytes[] data)",
  "function aggregate((address target, bytes callData)[] calls)",
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls)",
  "function tryAggregate(bool requireSuccess, (address target, bytes callData)[] calls)",
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures)",
  "function multiSend(bytes transactions)",
  "function deposit()",
  "function withdraw(uint256 amount)",
  "function transferOwnership(address newOwner)",
  "function renounceOwnership()",
  "function upgradeTo(address newImplementation)",
  "function upgradeToAndCall(address newImplementation, bytes data)",
  "function addOwnerWithThreshold(address owner, uint256 threshold)",
  "function removeOwner(address prevOwner, address owner, uint256 threshold)",
  "function swapOwner(address prevOwner, address oldOwner, address newOwner)",
  "function changeThreshold(uint256 threshold)",
  "function enableModule(address module)",
  "function setGuard(address guard)",
  "function setFallbackHandler(address handler)",
]);

export interface TokenMeta {
  symbol?: string;
  decimals?: number;
}

export interface CallInput {
  data: Hex;
  to?: string;
  value?: bigint;
  chainId?: number;
  /** Token metadata for `to`, when the caller looked it up. */
  token?: TokenMeta;
  /** Function signatures for unknown selectors, when the caller looked them up. */
  signatures?: Record<string, string[]>;
}

export interface DecodedArg {
  name: string;
  type: string;
  value: string;
}

export interface DecodedCall {
  selector: string;
  functionName?: string;
  signature?: string;
  /** Candidate signatures from a public signature database for unknown selectors. */
  guesses?: string[];
  args: DecodedArg[];
  summary: string;
  flags: Flag[];
  to?: string;
  toLabel?: string;
  value?: bigint;
  nested: DecodedCall[];
  /** Addresses that receive power or funds: spenders, operators, recipients. */
  counterparties: { role: string; address: string }[];
}

function argValue(v: unknown): string {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
  if (v && typeof v === "object") return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
  return String(v);
}

function amountText(raw: bigint, token?: TokenMeta, bits = 256): string {
  if (isUnlimited(raw, bits)) return `unlimited ${token?.symbol ?? "tokens"}`;
  if (token?.decimals !== undefined) return `${formatAmount(raw, token.decimals)} ${token.symbol ?? ""}`.trim();
  return `${raw.toString()} base units${token?.symbol ? ` of ${token.symbol}` : ""}`;
}

function who(address: string, chainId?: number): string {
  const k = knownContract(address, chainId);
  return k ? `${k.label} (${shortAddress(address)})` : shortAddress(address);
}

/** Splits Safe multiSend packed bytes into individual calls. */
export function unpackMultiSend(packed: Hex): { operation: number; to: string; value: bigint; data: Hex }[] {
  const out: { operation: number; to: string; value: bigint; data: Hex }[] = [];
  const hex = packed.slice(2);
  let i = 0;
  while (i < hex.length) {
    if (i + 2 + 40 + 64 + 64 > hex.length) throw new Error("Malformed multiSend payload");
    const operation = parseInt(hex.slice(i, i + 2), 16);
    i += 2;
    const to = `0x${hex.slice(i, i + 40)}`;
    i += 40;
    const value = BigInt(`0x${hex.slice(i, i + 64)}`);
    i += 64;
    const len = Number(BigInt(`0x${hex.slice(i, i + 64)}`));
    i += 64;
    if (i + len * 2 > hex.length) throw new Error("Malformed multiSend payload");
    const data = `0x${hex.slice(i, i + len * 2)}` as Hex;
    i += len * 2;
    out.push({ operation, to, value, data });
  }
  return out;
}

const MAX_STEPS = 50;
const MAX_DEPTH = 3;

/** Marks a batch whose steps are not all decoded, so nothing treats it as fully read. */
function hiddenSteps(total: number, depth: number): Flag[] {
  if (total === 0 || (depth < MAX_DEPTH && total <= MAX_STEPS)) return [];
  const why = depth >= MAX_DEPTH ? "Batches are nested deeper than Morblet reads." : `Only the first ${MAX_STEPS} of ${total} steps are shown.`;
  return [{ id: "hidden-steps", severity: "danger", title: "Some steps can't be shown", detail: `${why} The rest could do anything. Drainers hide calls this way.` }];
}

export function decodeCall(input: CallInput, depth = 0): DecodedCall {
  const data = input.data;
  const toLabel = input.to ? knownContract(input.to, input.chainId)?.label : undefined;
  const base: DecodedCall = {
    selector: data.length >= 10 ? data.slice(0, 10).toLowerCase() : data,
    args: [],
    summary: "",
    flags: [],
    to: input.to,
    toLabel,
    value: input.value,
    nested: [],
    counterparties: [],
  };

  if (!isHex(data) || data.length % 2 !== 0) {
    base.summary = "This is not valid hex calldata.";
    base.flags.push({ id: "bad-hex", severity: "warning", title: "Not valid calldata", detail: "Check that you pasted the full data field." });
    return base;
  }
  if (data === "0x" || data.length < 10) {
    const v = input.value ?? 0n;
    base.summary = v > 0n ? `Sends ${formatAmount(v, 18)} of the native coin${input.to ? ` to ${who(input.to, input.chainId)}` : ""}.` : "Empty call with no data.";
    if (input.to) base.counterparties.push({ role: "recipient", address: input.to });
    return base;
  }

  let decoded: { functionName: string; args?: readonly unknown[] };
  try {
    decoded = decodeFunctionData({ abi: DECODER_ABI, data }) as { functionName: string; args?: readonly unknown[] };
  } catch {
    const guesses = input.signatures?.[base.selector] ?? [];
    base.guesses = guesses;
    base.summary = guesses.length
      ? `Calls ${guesses[0]} on ${input.to ? who(input.to, input.chainId) : "a contract"}. Morblet can't read its arguments.`
      : `Calls an unknown function (${base.selector})${input.to ? ` on ${who(input.to, input.chainId)}` : ""}.`;
    base.flags.push({
      id: "unknown-function",
      severity: "warning",
      title: "Unknown function",
      detail: "Morblet can't read what this call does. Only sign it if you trust the site and the contract.",
    });
    return base;
  }

  const fn = DECODER_ABI.find(
    (f) => f.type === "function" && f.name === decoded.functionName && f.inputs.length === (decoded.args?.length ?? 0),
  );
  base.functionName = decoded.functionName;
  if (fn && fn.type === "function") {
    base.signature = `${fn.name}(${fn.inputs.map((i) => i.type).join(",")})`;
    base.args = fn.inputs.map((inp, idx) => ({
      name: inp.name ?? `arg${idx}`,
      type: inp.type,
      value: argValue(decoded.args?.[idx]),
    }));
  }
  const a = (decoded.args ?? []) as unknown[];
  const target = input.to ? who(input.to, input.chainId) : "the contract";
  const tokenName = input.token?.symbol ?? (toLabel ? toLabel : "this token");
  const flags = base.flags;
  const cp = base.counterparties;
  const unknownParty = (addr: string) => !knownContract(addr, input.chainId);

  switch (decoded.functionName) {
    case "approve": {
      if (a.length === 4) {
        // Permit2 approve(token, spender, amount, expiration)
        const [token, spender, amount, expiration] = a as [string, string, bigint, number];
        cp.push({ role: "spender", address: spender });
        const exp = Number(expiration);
        base.summary = `Lets ${who(spender, input.chainId)} move ${amountText(amount, undefined, 160)} of token ${shortAddress(token)} through Permit2 until ${exp ? new Date(exp * 1000).toISOString().slice(0, 10) : "it is revoked"}.`;
        if (isUnlimited(amount, 160)) flags.push({ id: "unlimited-approval", severity: "warning", title: "Unlimited approval", detail: "The spender can take any amount of this token until the approval expires." });
        if (unknownParty(spender)) flags.push({ id: "unknown-spender", severity: "warning", title: "Unknown spender", detail: "Morblet doesn't recognise this spender. Check it on the explorer." });
        break;
      }
      const [spender, amount] = a as [string, bigint];
      cp.push({ role: "spender", address: spender });
      if (amount === 0n) {
        base.summary = `Removes the approval for ${who(spender, input.chainId)} to spend ${tokenName}.`;
        flags.push({ id: "revoke", severity: "info", title: "Revokes an approval", detail: "Setting an allowance to zero removes access." });
      } else {
        base.summary = `Gives ${who(spender, input.chainId)} the right to move ${amountText(amount, input.token)} out of your wallet.`;
        if (isUnlimited(amount)) flags.push({ id: "unlimited-approval", severity: "warning", title: "Unlimited approval", detail: "The spender can take any amount of this token, now and later, until you revoke it." });
        if (unknownParty(spender)) flags.push({ id: "unknown-spender", severity: "warning", title: "Unknown spender", detail: "Morblet doesn't recognise this spender. Check it on the explorer." });
      }
      break;
    }
    case "increaseAllowance": {
      const [spender, amount] = a as [string, bigint];
      cp.push({ role: "spender", address: spender });
      base.summary = `Raises what ${who(spender, input.chainId)} can spend by ${amountText(amount, input.token)}.`;
      if (isUnlimited(amount)) flags.push({ id: "unlimited-approval", severity: "warning", title: "Unlimited approval", detail: "The spender can take any amount of this token until you revoke it." });
      if (unknownParty(spender)) flags.push({ id: "unknown-spender", severity: "warning", title: "Unknown spender", detail: "Morblet doesn't recognise this spender. Check it on the explorer." });
      break;
    }
    case "decreaseAllowance": {
      const [spender, amount] = a as [string, bigint];
      base.summary = `Lowers what ${who(spender, input.chainId)} can spend by ${amountText(amount, input.token)}.`;
      break;
    }
    case "transfer": {
      const [to, amount] = a as [string, bigint];
      cp.push({ role: "recipient", address: to });
      base.summary = `Sends ${amountText(amount, input.token)} to ${who(to, input.chainId)}.`;
      break;
    }
    case "transferFrom": {
      const [from, to, amount] = a as [string, string, bigint];
      cp.push({ role: "recipient", address: to });
      base.summary =
        input.token?.decimals !== undefined
          ? `Moves ${amountText(amount, input.token)} from ${who(from, input.chainId)} to ${who(to, input.chainId)}.`
          : `Moves ${amount.toString()} base units (token #${amount.toString()} if this is an NFT) from ${who(from, input.chainId)} to ${who(to, input.chainId)}.`;
      break;
    }
    case "setApprovalForAll": {
      const [operator, approved] = a as [string, boolean];
      cp.push({ role: "operator", address: operator });
      if (approved) {
        base.summary = `Gives ${who(operator, input.chainId)} control of every item you hold in ${target}.`;
        flags.push({
          id: "approval-for-all",
          severity: unknownParty(operator) ? "danger" : "warning",
          title: "Full collection access",
          detail: unknownParty(operator)
            ? "An unknown address gets to move all your NFTs in this collection. This is how most NFT drains start."
            : "The operator can move all your NFTs in this collection until you revoke it.",
        });
      } else {
        base.summary = `Removes ${who(operator, input.chainId)}'s access to your items in ${target}.`;
        flags.push({ id: "revoke", severity: "info", title: "Revokes an approval", detail: "Operator access is turned off." });
      }
      break;
    }
    case "safeTransferFrom": {
      const [from, to, id, amount] = a as [string, string, bigint, bigint | string | undefined];
      cp.push({ role: "recipient", address: to });
      base.summary =
        typeof amount === "bigint"
          ? `Sends ${amount.toString()} of item #${id.toString()} from ${who(from, input.chainId)} to ${who(to, input.chainId)}.`
          : `Sends NFT #${id.toString()} from ${who(from, input.chainId)} to ${who(to, input.chainId)}.`;
      break;
    }
    case "safeBatchTransferFrom": {
      const [from, to, ids] = a as [string, string, bigint[]];
      cp.push({ role: "recipient", address: to });
      base.summary = `Sends ${ids.length} kinds of items from ${who(from, input.chainId)} to ${who(to, input.chainId)}.`;
      break;
    }
    case "permit": {
      const [owner, spender, value, deadline] = a as [string, string, bigint, bigint];
      cp.push({ role: "spender", address: spender });
      base.summary = `Submits a signed permit letting ${who(spender, input.chainId)} spend ${amountText(value, input.token)} from ${who(owner, input.chainId)}.`;
      if (isUnlimited(value)) flags.push({ id: "unlimited-approval", severity: "warning", title: "Unlimited approval", detail: "The spender can take any amount of this token." });
      void deadline;
      break;
    }
    case "lockdown": {
      const [pairs] = a as [{ token: string; spender: string }[]];
      base.summary = `Revokes ${pairs.length} Permit2 approval${pairs.length === 1 ? "" : "s"} at once.`;
      flags.push({ id: "revoke", severity: "info", title: "Revokes approvals", detail: "Permit2 lockdown sets these allowances to zero." });
      break;
    }
    case "invalidateNonces": {
      base.summary = "Cancels pending Permit2 signatures for one token and spender.";
      break;
    }
    case "multicall":
    case "aggregate":
    case "aggregate3":
    case "tryAggregate": {
      let calls: { target?: string; data: Hex }[] = [];
      if (decoded.functionName === "multicall") {
        const list = (a.length === 2 ? a[1] : a[0]) as Hex[];
        calls = list.map((d) => ({ target: input.to, data: d }));
      } else if (decoded.functionName === "tryAggregate") {
        calls = (a[1] as { target: string; callData: Hex }[]).map((c) => ({ target: c.target, data: c.callData }));
      } else {
        calls = (a[0] as { target: string; callData: Hex }[]).map((c) => ({ target: c.target, data: c.callData }));
      }
      base.summary = `Runs ${calls.length} call${calls.length === 1 ? "" : "s"} in one transaction.`;
      flags.push(...hiddenSteps(calls.length, depth));
      if (depth < MAX_DEPTH) {
        base.nested = calls.slice(0, MAX_STEPS).map((c) => decodeCall({ data: c.data, to: c.target, chainId: input.chainId, signatures: input.signatures }, depth + 1));
      }
      break;
    }
    case "multiSend": {
      const [packed] = a as [Hex];
      try {
        const calls = unpackMultiSend(packed);
        base.summary = `Safe batch of ${calls.length} transaction${calls.length === 1 ? "" : "s"}.`;
        flags.push(...hiddenSteps(calls.length, depth));
        if (depth < MAX_DEPTH) {
          base.nested = calls.slice(0, MAX_STEPS).map((c) => {
            const d = decodeCall({ data: c.data, to: c.to, value: c.value, chainId: input.chainId, signatures: input.signatures }, depth + 1);
            if (c.operation === 1) d.flags.unshift({ id: "delegatecall", severity: "danger", title: "Delegate call", detail: "This step runs another contract's code with full control of the Safe." });
            return d;
          });
        }
      } catch {
        base.summary = "Safe batch with a malformed payload.";
        flags.push({ id: "bad-multisend", severity: "danger", title: "Malformed batch", detail: "The batch payload doesn't parse. Don't sign it." });
      }
      break;
    }
    case "execTransaction": {
      const [to, value, inner, operation] = a as [string, bigint, Hex, number];
      base.summary = `Executes a Safe transaction to ${who(to, input.chainId)}${value > 0n ? ` sending ${formatAmount(value, 18)} native coin` : ""}.`;
      if (Number(operation) === 1) flags.push({ id: "delegatecall", severity: "danger", title: "Delegate call", detail: "The Safe runs another contract's code with full control of its funds and settings." });
      flags.push(...hiddenSteps(1, depth));
      if (depth < MAX_DEPTH) base.nested = [decodeCall({ data: inner, to, value, chainId: input.chainId, signatures: input.signatures }, depth + 1)];
      break;
    }
    case "deposit":
      base.summary = `Wraps ${formatAmount(input.value ?? 0n, 18)} native coin.`;
      break;
    case "withdraw": {
      const [amount] = a as [bigint];
      base.summary = `Unwraps ${formatAmount(amount, 18)} wrapped coin.`;
      break;
    }
    case "transferOwnership": {
      const [owner] = a as [string];
      cp.push({ role: "new owner", address: owner });
      base.summary = `Makes ${who(owner, input.chainId)} the owner of ${target}.`;
      flags.push({ id: "ownership", severity: "danger", title: "Hands over control", detail: "The new owner gets every admin power of this contract." });
      break;
    }
    case "renounceOwnership":
      base.summary = `Removes the owner of ${target} for good.`;
      flags.push({ id: "ownership", severity: "warning", title: "Gives up ownership", detail: "Admin functions can never be used again." });
      break;
    case "upgradeTo":
    case "upgradeToAndCall": {
      const [impl] = a as [string];
      base.summary = `Replaces the code of ${target} with ${shortAddress(impl)}.`;
      flags.push({ id: "upgrade", severity: "danger", title: "Contract upgrade", detail: "New code takes over this contract and everything it holds." });
      break;
    }
    case "addOwnerWithThreshold":
    case "removeOwner":
    case "swapOwner":
    case "changeThreshold":
    case "enableModule":
    case "setGuard":
    case "setFallbackHandler": {
      const labels: Record<string, string> = {
        addOwnerWithThreshold: "Adds a Safe owner",
        removeOwner: "Removes a Safe owner",
        swapOwner: "Replaces a Safe owner",
        changeThreshold: "Changes how many signatures the Safe needs",
        enableModule: "Adds a module that can move Safe funds without signatures",
        setGuard: "Sets a guard that checks every Safe transaction",
        setFallbackHandler: "Changes the Safe fallback handler",
      };
      base.summary = `${labels[decoded.functionName]}.`;
      flags.push({
        id: "safe-admin",
        severity: decoded.functionName === "enableModule" || decoded.functionName === "setFallbackHandler" ? "danger" : "warning",
        title: "Changes Safe settings",
        detail: "Check every address and number with the other signers before signing.",
      });
      break;
    }
    default:
      base.summary = `Calls ${decoded.functionName} on ${target}.`;
  }

  if ((input.value ?? 0n) > 0n && decoded.functionName !== "deposit" && decoded.functionName !== "execTransaction") {
    flags.push({ id: "sends-value", severity: "info", title: "Sends native coin", detail: `This call also sends ${formatAmount(input.value!, 18)} native coin.` });
  }
  return base;
}

/** All selectors in a call tree that Morblet couldn't decode. */
export function unknownSelectors(call: DecodedCall, out = new Set<string>()): Set<string> {
  if (!call.functionName && call.selector.length === 10) out.add(call.selector);
  for (const n of call.nested) unknownSelectors(n, out);
  return out;
}

/** Flattens flags across a call tree. */
export function allFlags(call: DecodedCall): Flag[] {
  return [...call.flags, ...call.nested.flatMap(allFlags)];
}

export function hexValue(v: string | undefined): bigint | undefined {
  if (!v) return undefined;
  try {
    return v.startsWith("0x") ? hexToBigInt(v as Hex) : BigInt(v);
  } catch {
    return undefined;
  }
}
