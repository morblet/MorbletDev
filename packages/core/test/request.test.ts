import { describe, expect, it } from "vitest";
import { encodeFunctionData, maxUint256, parseAbi, stringToHex } from "viem";
import { analyzeWalletRequest } from "../src";

const ERC20 = parseAbi(["function approve(address,uint256)", "function transfer(address,uint256)"]);
const ME = "0x1000000000000000000000000000000000000001";
const UNKNOWN = "0x9999999999999999999999999999999999999999";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

describe("wallet request analysis", () => {
  it("eth_sendTransaction: explains the call and prepares a simulation", () => {
    const data = encodeFunctionData({ abi: ERC20, functionName: "approve", args: [UNKNOWN, maxUint256] });
    const a = analyzeWalletRequest("eth_sendTransaction", [{ from: ME, to: USDC_BASE, data, value: "0x0" }], { walletChainId: "0x2105" });
    expect(a.kind).toBe("transaction");
    expect(a.chainId).toBe(8453);
    expect(a.simulate).toEqual({ from: ME, calls: [{ to: USDC_BASE, value: undefined, data }] });
    expect(a.flags.map((f) => f.id)).toContain("unlimited-approval");
    expect(a.verdict).not.toBe("clear");
  });

  it("wallet_sendCalls: one explanation per call, all simulated together", () => {
    const transfer = encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [UNKNOWN, 5n] });
    const a = analyzeWalletRequest("wallet_sendCalls", [{ version: "2.0.0", chainId: "0x1", from: ME, calls: [{ to: USDC_BASE, data: transfer }, { to: UNKNOWN, value: "0x10" }] }]);
    expect(a.title).toBe("Batch of 2 calls");
    expect(a.chainId).toBe(1);
    expect(a.explanations).toHaveLength(2);
    expect(a.simulate?.calls[1]).toEqual({ to: UNKNOWN, value: "16", data: undefined });
  });

  it("eth_signTypedData_v4: reads typed data in either param order", () => {
    const td = { domain: { name: "Permit2", chainId: 8453, verifyingContract: "0x000000000022D473030F116dDEE9F6B43aC78BA3" }, types: { PermitSingle: [{ name: "spender", type: "address" }, { name: "sigDeadline", type: "uint256" }] }, primaryType: "PermitSingle", message: { spender: UNKNOWN, sigDeadline: "1" } };
    const a = analyzeWalletRequest("eth_signTypedData_v4", [ME, JSON.stringify(td)]);
    const b = analyzeWalletRequest("eth_signTypedData_v4", [td, ME]);
    expect(a.kind).toBe("typed-data");
    expect(a.from).toBe(ME);
    expect(b.explanations[0]!.kind).toBe("typed-data");
    expect(a.simulate).toBeUndefined();
  });

  it("personal_sign: reads hex text, both param orders", () => {
    const msg = stringToHex("Hello from the app");
    expect(analyzeWalletRequest("personal_sign", [msg, ME]).explanations[0]!.fields[0]!.value).toBe("Hello from the app");
    expect(analyzeWalletRequest("personal_sign", [ME, msg]).explanations[0]!.fields[0]!.value).toBe("Hello from the app");
  });

  it("personal_sign: flags a sign-in for another site", () => {
    const siwe = `app.uniswap.org wants you to sign in with your Ethereum account:\n${ME}\n\nURI: https://app.uniswap.org\nVersion: 1\nChain ID: 1\nNonce: abc12345\nIssued At: 2026-11-22T00:00:00Z`;
    const fake = analyzeWalletRequest("personal_sign", [stringToHex(siwe), ME], { origin: "https://app-uniswap.claims" });
    expect(fake.verdict).toBe("danger");
    expect(fake.flags.map((f) => f.id)).toContain("siwe-other-site");
    const real = analyzeWalletRequest("personal_sign", [stringToHex(siwe), ME], { origin: "https://app.uniswap.org" });
    expect(real.flags.map((f) => f.id)).not.toContain("siwe-other-site");
  });

  it("wallet_sendCalls: every call is read, even past the simulation limit", () => {
    const revoke = encodeFunctionData({ abi: ERC20, functionName: "approve", args: [UNKNOWN, 0n] });
    const drain = encodeFunctionData({ abi: ERC20, functionName: "approve", args: [UNKNOWN, maxUint256] });
    const calls = [...Array.from({ length: 10 }, () => ({ to: USDC_BASE, data: revoke })), { to: USDC_BASE, data: drain }];
    const a = analyzeWalletRequest("wallet_sendCalls", [{ from: ME, chainId: "0x2105", calls }]);
    expect(a.explanations).toHaveLength(11);
    expect(a.flags.map((f) => f.id)).toContain("unlimited-approval");
    expect(a.simulate).toBeUndefined();
    expect(a.simulateSkipped).toMatch(/11 calls/);
  });

  it("eth_sendTransaction: data and input that differ are danger", () => {
    expect(analyzeWalletRequest("eth_sendTransaction", [{ from: ME, to: USDC_BASE, data: "0x", input: "0x12345678" }]).verdict).toBe("danger");
  });

  it("eth_sign is always danger", () => {
    const a = analyzeWalletRequest("eth_sign", [ME, "0x3f2a9c4e8b1d7f6a5c0e9b8d7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f"]);
    expect(a.verdict).toBe("danger");
    expect(a.kind).toBe("blind-hash");
  });
});
