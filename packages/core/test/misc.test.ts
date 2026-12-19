import { describe, expect, it } from "vitest";
import { concat, encodeAbiParameters, encodeFunctionData, keccak256, maxUint256, parseAbi, toHex, stringToHex } from "viem";
import {
  analyzeLink,
  collectApprovals,
  computeSafeTx,
  DEFAULT_POLICY,
  delegateFromCode,
  evaluateSignature,
  evaluateTx,
  findLookalikes,
  isLookalike,
  ownerTopic,
  rateApproval,
  scoreHealth,
  TOPIC_APPROVAL,
  TOPIC_APPROVAL_FOR_ALL,
  TOPIC_PERMIT2_APPROVAL,
  validatePolicy,
  type ApprovalStatus,
  type WardenPolicy,
} from "../src";

const ZERO = "0x0000000000000000000000000000000000000000";
const SAFE = "0x1234567890123456789012345678901234567890";
const TO = "0x9999999999999999999999999999999999999999";

describe("Safe transaction hash", () => {
  it("matches an independent EIP-712 encoding with Safe's constants", () => {
    const DOMAIN_TYPEHASH = keccak256(stringToHex("EIP712Domain(uint256 chainId,address verifyingContract)"));
    const SAFE_TX_TYPEHASH = keccak256(stringToHex("SafeTx(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,uint256 nonce)"));
    // Constants hard-coded in Safe 1.3.0+ (SafeL2.sol / Safe.sol).
    expect(DOMAIN_TYPEHASH).toBe("0x47e79534a245952e8b16893a336b85a3d9ea9fa8c573f3d803afb92a79469218");
    expect(SAFE_TX_TYPEHASH).toBe("0xbb8310d486368db6bd6f849402fdd73ad53d316b5a4b2644ad6efe0f941286d8");

    const data = "0xa9059cbb0000000000000000000000009999999999999999999999999999999999999999000000000000000000000000000000000000000000000000000000000000000a" as const;
    const tx = { chainId: 8453, safe: SAFE, version: "1.4.1", to: TO, value: 7n, data, operation: 0 as const, safeTxGas: 0n, baseGas: 0n, gasPrice: 0n, gasToken: ZERO, refundReceiver: ZERO, nonce: 42n };
    const r = computeSafeTx(tx);

    const domainSeparator = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }, { type: "address" }], [DOMAIN_TYPEHASH, 8453n, SAFE]));
    const structHash = keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }, { type: "bytes32" }, { type: "uint8" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint256" }],
        [SAFE_TX_TYPEHASH, TO, 7n, keccak256(data), 0, 0n, 0n, 0n, ZERO, ZERO, 42n],
      ),
    );
    const expected = keccak256(concat(["0x1901", domainSeparator, structHash]));
    expect(r.domainHash).toBe(domainSeparator);
    expect(r.messageHash).toBe(structHash);
    expect(r.safeTxHash).toBe(expected);
    expect(r.call.functionName).toBe("transfer");
    expect(r.verdict).toBe("clear");
  });
  it("pre-1.3 domain has no chain id", () => {
    const base = { chainId: 1, safe: SAFE, to: TO, value: 0n, data: "0x" as const, operation: 0 as const, safeTxGas: 0n, baseGas: 0n, gasPrice: 0n, gasToken: ZERO, refundReceiver: ZERO, nonce: 0n };
    const a = computeSafeTx({ ...base, version: "1.2.0" });
    const b = computeSafeTx({ ...base, version: "1.3.0" });
    const DT = keccak256(stringToHex("EIP712Domain(address verifyingContract)"));
    expect(a.domainHash).toBe(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "address" }], [DT, SAFE])));
    expect(a.safeTxHash).not.toBe(b.safeTxHash);
  });
  it("delegatecall to an unknown contract is danger, to MultiSend is info", () => {
    const base = { chainId: 1, safe: SAFE, version: "1.3.0", value: 0n, data: "0x" as const, safeTxGas: 0n, baseGas: 0n, gasPrice: 0n, gasToken: ZERO, refundReceiver: ZERO, nonce: 0n };
    expect(computeSafeTx({ ...base, to: TO, operation: 1 }).verdict).toBe("danger");
    expect(computeSafeTx({ ...base, to: "0x40A2aCCbd92BCA938b02010E17A5b8929b49130D", operation: 1 }).flags[0]!.id).toBe("delegatecall-multisend");
  });
  it("gas refund and validation", () => {
    const base = { chainId: 1, safe: SAFE, version: "1.3.0", to: TO, value: 0n, data: "0x" as const, operation: 0 as const, safeTxGas: 0n, baseGas: 0n, gasPrice: 1n, gasToken: ZERO, refundReceiver: TO, nonce: 0n };
    expect(computeSafeTx(base).flags.map((f) => f.id)).toContain("gas-refund");
    expect(() => computeSafeTx({ ...base, to: "nope" })).toThrow(/valid address/);
    expect(() => computeSafeTx({ ...base, version: "x" })).toThrow(/version/);
  });
});

describe("look-alike addresses", () => {
  const real = "0xA1b2C3d4E5f60718293a4B5c6D7e8F9012345678";
  it("detects prefix+suffix copies, case-insensitive", () => {
    const fake = "0xa1b2000000000000000000000000000000005678";
    expect(isLookalike(fake, real)).toBe(true);
    expect(isLookalike(real.toLowerCase(), real)).toBe(false);
    expect(isLookalike("0x0000000000000000000000000000000000000001", real)).toBe(false);
    const m = findLookalikes([fake, real], [real]);
    expect(m).toHaveLength(1);
    expect(m[0]!.prefix).toBe(4);
    expect(m[0]!.suffix).toBe(4);
  });
});

describe("link check", () => {
  it("official domains are clear", () => {
    const r = analyzeLink("https://app.uniswap.org/swap");
    expect(r.official).toBe("Uniswap");
    expect(r.verdict).toBe("clear");
  });
  it("typosquats", () => {
    expect(analyzeLink("uniswaap.org").impersonates).toBe("Uniswap");
    expect(analyzeLink("https://metamask.io.wallet-sync.xyz").verdict).toBe("danger");
    expect(analyzeLink("opensea.app").verdict).toBe("danger");
    expect(analyzeLink("https://claim-uniswap.com/airdrop").verdict).toBe("danger");
  });
  it("homoglyph punycode", () => {
    const r = analyzeLink("https://uniswаp.org");
    expect(r.flags.map((f) => f.id)).toEqual(expect.arrayContaining(["punycode", "typosquat"]));
    expect(r.host).toBe("uniswаp.org");
  });
  it("does not flag ordinary words", () => {
    expect(analyzeLink("https://database.com").verdict).toBe("clear");
    expect(analyzeLink("https://finance.yahoo.com").verdict).toBe("clear");
    expect(analyzeLink("https://dave.com").verdict).toBe("clear");
    expect(analyzeLink("https://github.com/x").verdict).toBe("clear");
  });
  it("structural tricks", () => {
    expect(analyzeLink("javascript:alert(1)").verdict).toBe("danger");
    expect(analyzeLink("https://uniswap.org@evil.example").flags.map((f) => f.id)).toContain("userinfo");
    expect(analyzeLink("http://1.2.3.4/claim").flags.map((f) => f.id)).toEqual(expect.arrayContaining(["ip-host", "no-tls", "bait"]));
    expect(analyzeLink("bit.ly/abc").flags[0]!.id).toBe("shortener");
  });
  it("blocklist callback", () => {
    expect(analyzeLink("https://evil.example", (h) => h === "evil.example").flags[0]!.id).toBe("blocklist");
  });
});

describe("Warden policy", () => {
  const abi = parseAbi(["function approve(address,uint256)", "function transfer(address,uint256)", "function multicall(bytes[])"]);
  const TOKEN = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
  const ROUTER = "0x2626664c2603336e57b271c5c0b26f421741e481";
  const ME = "0x1111111111111111111111111111111111111111";
  const policy: WardenPolicy = { ...DEFAULT_POLICY, allowContracts: [TOKEN, ROUTER], allowRecipients: [ME] };
  const now = new Date("2026-11-22T10:00:00Z");
  const fresh = { day: "2026-11-22", nativeSpent: 0n };

  it("validates", () => {
    expect(validatePolicy(DEFAULT_POLICY)).toEqual(DEFAULT_POLICY);
    expect(() => validatePolicy({ ...DEFAULT_POLICY, maxNativePerTx: "0.1" })).toThrow(/maxNativePerTx/);
    expect(() => validatePolicy({ ...DEFAULT_POLICY, allowContracts: ["nope"] })).toThrow(/allowContracts/);
  });
  it("small native transfer to allowed recipient is allowed", () => {
    expect(evaluateTx(policy, { chainId: 8453, to: ME, value: 1000n }, fresh, now).decision).toBe("allow");
  });
  it("native transfer to unknown recipient asks", () => {
    expect(evaluateTx(policy, { chainId: 8453, to: TO, value: 1000n }, fresh, now).decision).toBe("ask");
  });
  it("limits", () => {
    expect(evaluateTx(policy, { chainId: 8453, to: ME, value: 10n ** 17n }, fresh, now).decision).toBe("ask");
    const spent = { day: "2026-11-22", nativeSpent: 45_000_000_000_000_000n };
    expect(evaluateTx(policy, { chainId: 8453, to: ME, value: 9_000_000_000_000_000n }, spent, now).decision).toBe("ask");
    // Yesterday's spend doesn't count.
    expect(evaluateTx(policy, { chainId: 8453, to: ME, value: 9_000_000_000_000_000n }, { ...spent, day: "2026-11-21" }, now).decision).toBe("allow");
  });
  it("chain and delegation are denied", () => {
    expect(evaluateTx(policy, { chainId: 1, to: ME }, fresh, now).decision).toBe("deny");
    expect(evaluateTx(policy, { chainId: 8453, to: ME, authorizationList: [{}] }, fresh, now).decision).toBe("deny");
  });
  it("approvals ask or deny; revokes pass", () => {
    const appr = encodeFunctionData({ abi, functionName: "approve", args: [ROUTER, maxUint256] });
    expect(evaluateTx(policy, { chainId: 8453, to: TOKEN, data: appr }, fresh, now).decision).toBe("ask");
    expect(evaluateTx({ ...policy, approvals: "deny" }, { chainId: 8453, to: TOKEN, data: appr }, fresh, now).decision).toBe("deny");
    const revoke = encodeFunctionData({ abi, functionName: "approve", args: [ROUTER, 0n] });
    expect(evaluateTx(policy, { chainId: 8453, to: TOKEN, data: revoke }, fresh, now).decision).toBe("allow");
  });
  it("token transfers check recipient and token contract", () => {
    const ok = encodeFunctionData({ abi, functionName: "transfer", args: [ME, 5n] });
    expect(evaluateTx(policy, { chainId: 8453, to: TOKEN, data: ok }, fresh, now).decision).toBe("allow");
    const bad = encodeFunctionData({ abi, functionName: "transfer", args: [TO, 5n] });
    expect(evaluateTx(policy, { chainId: 8453, to: TOKEN, data: bad }, fresh, now).decision).toBe("ask");
    expect(evaluateTx(policy, { chainId: 8453, to: TO, data: ok }, fresh, now).decision).toBe("ask");
    expect(evaluateTx({ ...policy, unknownContracts: "deny" }, { chainId: 8453, to: TO, data: ok }, fresh, now).decision).toBe("deny");
  });
  it("batches are judged by their worst step", () => {
    const appr = encodeFunctionData({ abi, functionName: "approve", args: [TO, maxUint256] });
    const ok = encodeFunctionData({ abi, functionName: "transfer", args: [ME, 1n] });
    const data = encodeFunctionData({ abi, functionName: "multicall", args: [[ok, appr]] });
    const r = evaluateTx(policy, { chainId: 8453, to: ROUTER, data }, fresh, now);
    expect(r.decision).toBe("ask");
    expect(r.reasons.some((x) => x.startsWith("Approval"))).toBe(true);
  });
  describe("value and hidden steps", () => {
    const agg = parseAbi([
      "function aggregate((address target, bytes callData)[] calls)",
      "function multiSend(bytes transactions)",
      "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures)",
    ]);
    const revoke = encodeFunctionData({ abi, functionName: "approve", args: [ROUTER, 0n] });
    const steal = encodeFunctionData({ abi, functionName: "transfer", args: [TO, 5n] });
    const ok = encodeFunctionData({ abi, functionName: "transfer", args: [ME, 5n] });
    const batch = (calls: `0x${string}`[], target: `0x${string}` = TOKEN) => encodeFunctionData({ abi: agg, functionName: "aggregate", args: [calls.map((callData) => ({ target, callData }))] });
    const run = (data: `0x${string}`, value = 0n, to: string = ROUTER) => evaluateTx(policy, { chainId: 8453, to, data, value }, fresh, now).decision;
    const send = (to: string, value: bigint) => `0x00${to.slice(2)}${value.toString(16).padStart(64, "0")}${"0".repeat(64)}` as const;
    const exec = (to: `0x${string}`, value: bigint) => encodeFunctionData({ abi: agg, functionName: "execTransaction", args: [to, value, "0x", 0, 0n, 0n, 0n, TO, TO, "0x"] });

    it("coins inside a revoke to an unknown contract ask", () => {
      expect(run(revoke, 1n, TO)).toBe("ask");
      expect(run(revoke, 0n, TO)).toBe("allow");
      expect(run(ok, 1n, TOKEN)).toBe("allow");
    });
    it("steps past the decoder's limits ask", () => {
      expect(run(batch(Array(50).fill(ok)))).toBe("allow");
      expect(run(batch([...Array(50).fill(ok), steal]))).toBe("ask");
      let deep = steal;
      for (let i = 0; i < 4; i++) deep = batch([deep], i ? ROUTER : TOKEN);
      expect(run(deep)).toBe("ask");
      expect(run(batch([batch([ok])], ROUTER))).toBe("allow");
    });
    it("coins sent by an inner step are checked", () => {
      const ms = (to: string, v: bigint) => encodeFunctionData({ abi: agg, functionName: "multiSend", args: [send(to, v)] });
      expect(run(ms(TO, 1n))).toBe("ask");
      expect(run(ms(ME, 1n))).toBe("allow");
      expect(run(ms(ME, 10n ** 20n))).toBe("ask");
      expect(run(exec(TO, 1n))).toBe("ask");
      expect(run(exec(ME, 1n))).toBe("allow");
      expect(run(exec(ME, 10n ** 20n))).toBe("ask");
    });
  });
  it("signatures", () => {
    expect(evaluateSignature(policy, keccak256("0x01")).decision).toBe("deny");
    expect(evaluateSignature(policy, "hello").decision).toBe("allow");
    expect(evaluateSignature(policy, JSON.stringify({ chainId: 1, address: TO, nonce: 0 })).decision).toBe("deny");
    const td = { domain: { name: "X", chainId: 8453 }, types: { M: [{ name: "a", type: "uint256" }] }, primaryType: "M", message: { a: "1" } };
    expect(evaluateSignature(policy, JSON.stringify(td)).decision).toBe("ask");
    expect(evaluateSignature(policy, JSON.stringify({ ...td, domain: { name: "X", chainId: 1 } })).decision).toBe("deny");
  });
  void toHex;
});

describe("approvals and health", () => {
  const owner = "0x1111111111111111111111111111111111111111";
  const tok = "0x2222222222222222222222222222222222222222";
  const sp = "0x3333333333333333333333333333333333333333";
  it("topic constants", () => {
    expect(keccak256(stringToHex("Approval(address,address,uint256)"))).toBe(TOPIC_APPROVAL);
    expect(keccak256(stringToHex("ApprovalForAll(address,address,bool)"))).toBe(TOPIC_APPROVAL_FOR_ALL);
    expect(keccak256(stringToHex("Approval(address,address,address,uint160,uint48)"))).toBe(TOPIC_PERMIT2_APPROVAL);
  });
  it("collects the latest event per pair", () => {
    const t = (a: string) => ownerTopic(a);
    const logs = [
      { address: tok, topics: [TOPIC_APPROVAL, t(owner), t(sp)], data: "0x", blockNumber: "0x10" },
      { address: tok, topics: [TOPIC_APPROVAL, t(owner), t(sp)], data: "0x", blockNumber: "0x20" },
      { address: tok, topics: [TOPIC_APPROVAL_FOR_ALL, t(owner), t(sp), null], data: "0x", blockNumber: "0x5" },
      { address: tok, topics: [TOPIC_APPROVAL, t(owner), t(ZERO), toHex(7n, { size: 32 })], data: "0x", blockNumber: "0x6" },
    ];
    const c = collectApprovals(logs);
    expect(c).toHaveLength(2);
    expect(c.find((x) => x.kind === "erc20")!.lastBlock).toBe(32);
  });
  it("rates and scores", () => {
    const base: ApprovalStatus = { kind: "erc20", token: tok, spender: sp, lastBlock: 1, allowance: maxUint256, spenderType: "eoa" };
    const eoa = rateApproval(base, 1, 2_000_000_000);
    expect(eoa.risk).toBe("danger");
    const verified = rateApproval({ ...base, spenderType: "contract-verified" }, 1, 2_000_000_000);
    expect(verified.risk).toBe("warning");
    const knownSp = rateApproval({ ...base, spender: "0x000000000022d473030f116ddee9f6b43ac78ba3", spenderType: "contract-verified" }, 1, 2_000_000_000);
    expect(knownSp.risk).toBe("info");
    const h = scoreHealth({ approvals: [eoa, verified], delegate: null, lookalikes: 1 });
    expect(h.score).toBe(100 - 25 - 6 - 5);
    expect(h.grade).toBe("Fair");
    expect(scoreHealth({ approvals: [], delegate: sp, lookalikes: 0 }).grade).toBe("At risk");
    expect(scoreHealth({ approvals: [], delegate: null, lookalikes: 0 }).score).toBe(100);
  });
  it("parses 7702 designators", () => {
    expect(delegateFromCode(`0xef0100${sp.slice(2)}`)).toBe(sp);
    expect(delegateFromCode("0x6080")).toBeNull();
    expect(delegateFromCode("0x")).toBeNull();
  });
});
