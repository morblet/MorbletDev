import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeFunctionData, encodePacked, keccak256, maxUint256, parseAbi, toHex, concat, stringToHex } from "viem";
import { decodeCall, explain, unknownSelectors, unpackMultiSend, formatAmount, formatExact } from "../src";

const ERC20 = parseAbi(["function approve(address,uint256)", "function transfer(address,uint256)", "function setApprovalForAll(address,bool)", "function multicall(bytes[])", "function multiSend(bytes)", "function transferOwnership(address)"]);
const UNKNOWN = "0x9999999999999999999999999999999999999999";
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const ROUTER = "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45";

describe("calldata decoder", () => {
  it("unlimited approve to unknown spender", () => {
    const data = encodeFunctionData({ abi: ERC20, functionName: "approve", args: [UNKNOWN, maxUint256] });
    const c = decodeCall({ data, to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", chainId: 1, token: { symbol: "USDC", decimals: 6 } });
    expect(c.functionName).toBe("approve");
    expect(c.summary).toContain("unlimited USDC");
    expect(c.flags.map((f) => f.id)).toEqual(["unlimited-approval", "unknown-spender"]);
    expect(c.counterparties).toEqual([{ role: "spender", address: UNKNOWN }]);
  });
  it("exact approve to a known router", () => {
    const data = encodeFunctionData({ abi: ERC20, functionName: "approve", args: [ROUTER, 1_500_000n] });
    const c = decodeCall({ data, chainId: 1, token: { symbol: "USDC", decimals: 6 } });
    expect(c.summary).toContain("1.5 USDC");
    expect(c.summary).toContain("Uniswap SwapRouter02");
    expect(c.flags).toHaveLength(0);
  });
  it("approve zero is a revoke", () => {
    const data = encodeFunctionData({ abi: ERC20, functionName: "approve", args: [UNKNOWN, 0n] });
    expect(decodeCall({ data }).flags[0]!.id).toBe("revoke");
  });
  it("setApprovalForAll to unknown is danger", () => {
    const data = encodeFunctionData({ abi: ERC20, functionName: "setApprovalForAll", args: [UNKNOWN, true] });
    expect(decodeCall({ data }).flags[0]!.severity).toBe("danger");
  });
  it("Permit2 approve overload", () => {
    const abi = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]);
    const data = encodeFunctionData({ abi, functionName: "approve", args: [UNKNOWN, ROUTER, (1n << 160n) - 1n, 0] });
    const c = decodeCall({ data, to: PERMIT2, chainId: 1 });
    expect(c.summary).toContain("Permit2");
    expect(c.flags.map((f) => f.id)).toContain("unlimited-approval");
  });
  it("multicall nests and collects unknown selectors", () => {
    const inner1 = encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [UNKNOWN, 5n] });
    const inner2 = "0xdeadbeef00000000" as const;
    const data = encodeFunctionData({ abi: ERC20, functionName: "multicall", args: [[inner1, inner2]] });
    const c = decodeCall({ data, to: ROUTER, chainId: 1 });
    expect(c.nested).toHaveLength(2);
    expect(c.nested[0]!.functionName).toBe("transfer");
    expect([...unknownSelectors(c)]).toEqual(["0xdeadbeef"]);
  });
  it("unknown selector uses provided signatures", () => {
    const c = decodeCall({ data: "0x12345678", to: UNKNOWN, signatures: { "0x12345678": ["claimRewards()"] } });
    expect(c.summary).toContain("claimRewards()");
    expect(c.flags[0]!.id).toBe("unknown-function");
  });
  it("multiSend unpacks and marks delegatecall steps", () => {
    const t = encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [UNKNOWN, 1n] });
    const packed = concat([
      encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [0, UNKNOWN, 0n, BigInt((t.length - 2) / 2), t]),
      encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [1, UNKNOWN, 0n, 0n, "0x"]),
    ]);
    expect(unpackMultiSend(packed)).toHaveLength(2);
    const data = encodeFunctionData({ abi: ERC20, functionName: "multiSend", args: [packed] });
    const c = decodeCall({ data });
    expect(c.nested[1]!.flags[0]!.id).toBe("delegatecall");
  });
  it("malformed multiSend", () => {
    const data = encodeFunctionData({ abi: ERC20, functionName: "multiSend", args: ["0x00ff"] });
    expect(decodeCall({ data }).flags[0]!.id).toBe("bad-multisend");
  });
  it("ownership transfer is danger", () => {
    const data = encodeFunctionData({ abi: ERC20, functionName: "transferOwnership", args: [UNKNOWN] });
    expect(decodeCall({ data }).flags[0]!.severity).toBe("danger");
  });
  it("invalid hex", () => {
    expect(decodeCall({ data: "0xzz" as `0x${string}` }).flags[0]!.id).toBe("bad-hex");
  });
});

describe("explain(): auto-detection", () => {
  const now = 1_790_000_000;
  const permit = {
    domain: { name: "USD Coin", version: "2", chainId: 1, verifyingContract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48" },
    types: {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
      Permit: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }],
    },
    primaryType: "Permit",
    message: { owner: "0x1111111111111111111111111111111111111111", spender: UNKNOWN, value: maxUint256.toString(), nonce: "0", deadline: maxUint256.toString() },
  };
  it("EIP-2612 permit to unknown spender", () => {
    const e = explain(JSON.stringify(permit), { nowSec: now });
    expect(e.kind).toBe("typed-data");
    expect(e.title).toBe("Token permit");
    expect(e.verdict).toBe("danger");
    expect(e.flags.map((f) => f.id)).toEqual(expect.arrayContaining(["unlimited-approval", "no-expiry", "unknown-spender"]));
    expect(e.hash).toMatch(/^0x[0-9a-f]{64}$/);
  });
  it("eth_signTypedData_v4 params array with string payload", () => {
    const e = explain(JSON.stringify(["0x1111111111111111111111111111111111111111", JSON.stringify(permit)]), { nowSec: now });
    expect(e.title).toBe("Token permit");
  });
  it("Seaport listing for zero", () => {
    const order = {
      domain: { name: "Seaport", version: "1.6", chainId: 1, verifyingContract: "0x0000000000000068F116a894984e2DB1123eB395" },
      types: {
        OrderComponents: [{ name: "offerer", type: "address" }, { name: "offer", type: "OfferItem[]" }, { name: "consideration", type: "ConsiderationItem[]" }, { name: "endTime", type: "uint256" }],
        OfferItem: [{ name: "token", type: "address" }, { name: "startAmount", type: "uint256" }],
        ConsiderationItem: [{ name: "token", type: "address" }, { name: "startAmount", type: "uint256" }, { name: "recipient", type: "address" }],
      },
      primaryType: "OrderComponents",
      message: {
        offerer: "0x1111111111111111111111111111111111111111",
        offer: [{ token: "0x3333333333333333333333333333333333333333", startAmount: "1" }],
        consideration: [{ token: "0x0000000000000000000000000000000000000000", startAmount: "1", recipient: UNKNOWN }],
        endTime: String(now + 3600),
      },
    };
    const e = explain(JSON.stringify(order), { nowSec: now });
    expect(e.title).toBe("Marketplace listing");
    expect(e.flags[0]!.id).toBe("free-listing");
  });
  it("EIP-7702 authorization", () => {
    const e = explain(JSON.stringify({ chainId: 0, address: UNKNOWN, nonce: 3 }));
    expect(e.kind).toBe("authorization");
    expect(e.flags.map((f) => f.id)).toEqual(["delegation-unknown", "all-chains"]);
  });
  it("transaction object with authorizationList", () => {
    const e = explain(JSON.stringify({ to: UNKNOWN, data: "0x", value: "0x0", authorizationList: [{ chainId: 1, address: UNKNOWN, nonce: 0 }] }));
    expect(e.kind).toBe("transaction");
    expect(e.verdict).toBe("danger");
  });
  it("raw 32-byte hash is blind signing", () => {
    const e = explain(keccak256("0x01"));
    expect(e.kind).toBe("hash");
    expect(e.verdict).toBe("danger");
  });
  it("hex-encoded sign-in message", () => {
    const msg = "app.example.com wants you to sign in with your Ethereum account:\n0x1111111111111111111111111111111111111111\n\nNonce: 1";
    const e = explain(stringToHex(msg));
    expect(e.kind).toBe("message");
    expect(e.title).toBe("Sign-in request");
  });
  it("calldata", () => {
    const data = encodeFunctionData({ abi: ERC20, functionName: "approve", args: [UNKNOWN, maxUint256] });
    const e = explain(data);
    expect(e.kind).toBe("calldata");
    expect(e.verdict).toBe("review");
  });
  it("bad json", () => {
    expect(explain("{nope").title).toBe("Invalid JSON");
  });
  it("empty", () => {
    expect(explain("   ").kind).toBe("unknown");
  });
  void encodeAbiParameters;
  void toHex;
});

describe("formatExact", () => {
  it("keeps every digit so small limits stay readable", () => {
    expect(formatExact(30_000_000_000_000n, 18)).toBe("0.00003");
    expect(formatExact(1234567890000000000000n, 18)).toBe("1,234.56789");
    expect(formatExact(0n, 18)).toBe("0");
  });
});

describe("formatAmount", () => {
  it("never rounds up and shows dust", () => {
    expect(formatAmount(1_999_999n, 6)).toBe("1.9999");
    expect(formatAmount(1n, 18)).toBe("<0.0001");
    expect(formatAmount(1234567890000000000000n, 18)).toBe("1,234.5678");
    expect(formatAmount(0n, 18)).toBe("0");
  });
});
