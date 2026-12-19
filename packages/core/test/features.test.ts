import { describe, expect, it } from "vitest";
import { encodeFunctionData, maxUint256, parseAbi, keccak256, stringToHex, recoverMessageAddress, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  badgeSvg,
  buildAutopsy,
  bundleBody,
  checkRelayBody,
  flashbotsMessage,
  isFlashbotsHeader,
  isWorse,
  judgeTx,
  permitInInput,
  planRescue,
  PERMIT2,
  readRawTx,
  RawTxError,
  rejectMessage,
  rescueRelay,
  securityScore,
  snapshotOf,
  victimFromTransfers,
  WATCH_ID,
  watchStatus,
  type AutopsyTransfer,
  type AutopsyTx,
  type RatedApproval,
  type RescueInput,
  type ScanReport,
  type WatchSnapshot,
} from "../src";

const VICTIM = "0x1111111111111111111111111111111111111111";
const TOKEN = "0x2222222222222222222222222222222222222222";
const DRAINER = "0x3333333333333333333333333333333333333333"; // drainer contract (spender)
const ATTACKER = "0x4444444444444444444444444444444444444444"; // EOA that calls the drainer
const RECEIVER = "0x5555555555555555555555555555555555555555";
const COLLECTOR = "0x6666666666666666666666666666666666666666";
const DEST = "0x7777777777777777777777777777777777777777";
const NOW = 1_800_000_000;
const ERC20 = parseAbi(["function approve(address spender, uint256 amount)", "function transfer(address to, uint256 amount)", "function transferFrom(address from, address to, uint256 amount)", "function setApprovalForAll(address operator, bool approved)"]);

function approval(p: Partial<RatedApproval>): RatedApproval {
  return { kind: "erc20", token: TOKEN, spender: DRAINER, allowance: maxUint256, lastBlock: 0, spenderType: "contract-verified", risk: "info", reasons: [], ...p };
}
const baseScore = { delegate: null, lookalikes: 0, historyComplete: true, unreadable: 0, chainId: 8453, nowSec: NOW };

describe("Wallet Security Score", () => {
  it("gives A with nothing open", () => {
    const s = securityScore({ ...baseScore, approvals: [] });
    expect(s.grade).toBe("A");
    expect(s.points).toBe(100);
    expect(s.items).toEqual([]);
    expect(s.partial).toBe(false);
  });

  it("caps the grade at D for one approval to a personal wallet, and every item names a fix", () => {
    const s = securityScore({ ...baseScore, approvals: [approval({ spenderType: "eoa" })] });
    expect(s.points).toBe(70);
    expect(s.grade).toBe("D");
    expect(s.items[0]!.id).toBe("approval-to-wallet");
    expect(s.items.every((i) => i.fix.tool && i.fix.label)).toBe(true);
  });

  it("caps each category at its maximum", () => {
    const many = Array.from({ length: 10 }, (_, i) => approval({ spender: `0x${String(i).repeat(40)}`.slice(0, 42), spenderType: "eoa" }));
    const s = securityScore({ ...baseScore, approvals: many });
    expect(s.items.find((i) => i.id === "approval-to-wallet")!.points).toBe(60);
    expect(s.grade).toBe("F");
  });

  it("fails an unknown EIP-7702 delegation and sends the user to Panic Button", () => {
    const s = securityScore({ ...baseScore, approvals: [], delegate: "0x8a67000000000000000000000000000000408a00" });
    expect(s.grade).toBe("F");
    expect(s.items[0]!.fix.tool).toBe("exit");
  });

  it("does not take points for a known smart account", () => {
    const s = securityScore({ ...baseScore, approvals: [], delegate: "0x63c0c19a282a1b52b07dd5a65b58948a07dae32b" });
    expect(s.points).toBe(100);
    expect(s.items[0]!.id).toBe("delegation-known");
  });

  it("counts old unlimited approvals and look-alikes, and ignores expired Permit2 allowances", () => {
    const s = securityScore({
      ...baseScore,
      lookalikes: 2,
      approvals: [approval({ lastTime: NOW - 400 * 86400, spender: "0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad" }), approval({ kind: "permit2", expiration: NOW - 10, spenderType: "eoa" })],
    });
    expect(s.items.map((i) => i.id).sort()).toEqual(["lookalikes", "old-approvals"]);
    expect(s.points).toBe(100 - 3 - 10);
    expect(s.counts.approvals).toBe(1);
  });

  it("marks the grade partial when data is missing", () => {
    const s = securityScore({ ...baseScore, approvals: [], lookalikes: null, historyComplete: false, unreadable: 2 });
    expect(s.partial).toBe(true);
    expect(s.partialReasons).toHaveLength(3);
  });
});

function tx(p: Partial<AutopsyTx>): AutopsyTx {
  return { hash: "0x" + "a".repeat(64), from: VICTIM, to: TOKEN, value: 0n, input: "0x", ok: true, timestamp: NOW, ...p };
}
function transfer(p: Partial<AutopsyTransfer>): AutopsyTransfer {
  return { hash: "0x" + "b".repeat(64), token: TOKEN, symbol: "USDC", decimals: 6, type: "ERC-20", from: VICTIM, to: RECEIVER, value: "5000000000", timestamp: NOW, ...p };
}
const h = (c: string) => "0x" + c.repeat(64);

describe("Drain Autopsy", () => {
  const approveTx = tx({ hash: h("1"), input: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [DRAINER, maxUint256] }), timestamp: NOW - 86400 });
  const drainTx = tx({ hash: h("2"), from: ATTACKER, to: DRAINER, input: "0xdeadbeef", timestamp: NOW });

  it("finds the approval that opened the door, the drain, losses, receivers and the collector", () => {
    const r = buildAutopsy({
      chainId: 1,
      victim: VICTIM,
      outgoing: [approveTx],
      transfers: [transfer({ hash: h("2") }), transfer({ hash: h("9"), from: RECEIVER, to: VICTIM, value: "1" })],
      drainTxs: [drainTx],
      forwards: [{ address: RECEIVER, hop: 1, transfers: [transfer({ hash: h("3"), from: RECEIVER, to: COLLECTOR, timestamp: NOW + 60 })] }],
      prices: { [TOKEN]: 1 },
    });
    expect(r.found).toBe(true);
    expect(r.cause).toBe("allowance");
    expect(r.door?.kind).toBe("approval");
    expect(r.door?.hash).toBe(h("1"));
    expect(r.door?.opens).toBe(1);
    expect(r.events.map((e) => e.kind)).toEqual(["approval", "drain"]);
    expect(r.losses).toEqual([expect.objectContaining({ symbol: "USDC", amount: "5,000", usd: 5000, taken: true })]);
    expect(r.totalUsd).toBe(5000);
    expect(r.receivers[0]!.address).toBe(RECEIVER);
    expect(r.flow).toContainEqual(expect.objectContaining({ from: RECEIVER, to: COLLECTOR, hop: 2 }));
    expect(r.collectors[0]!.address).toBe(COLLECTOR);
  });

  it("recognises a drain that used a signed permit, even nested inside a drainer call", () => {
    const permit = encodeFunctionData({
      abi: parseAbi(["function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)"]),
      args: [VICTIM, DRAINER, maxUint256, 9999999999n, 27, h("c") as Hex, h("d") as Hex],
    });
    const wrapped = encodeFunctionData({ abi: parseAbi(["function multicall(bytes[] data)"]), args: [[permit]] });
    expect(permitInInput(permit, VICTIM)).toEqual({ selector: "0xd505accf", nested: false });
    expect(permitInInput(wrapped, VICTIM)?.nested).toBe(true);
    expect(permitInInput(wrapped, RECEIVER)).toBeNull();
    const r = buildAutopsy({ chainId: 1, victim: VICTIM, outgoing: [], transfers: [transfer({ hash: h("2") })], drainTxs: [tx({ hash: h("2"), from: ATTACKER, to: DRAINER, input: wrapped })] });
    expect(r.cause).toBe("permit");
    expect(r.door?.kind).toBe("permit");
  });

  it("calls it a leaked key when the wallet itself signed the transfers out", () => {
    const send = tx({ hash: h("4"), input: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [ATTACKER, 1n] }) });
    const native = tx({ hash: h("5"), to: ATTACKER, value: 10n ** 18n, timestamp: NOW + 30 });
    const r = buildAutopsy({ chainId: 1, victim: VICTIM, outgoing: [send, native], transfers: [transfer({ hash: h("4"), to: ATTACKER })], drainTxs: [], focusHash: h("4"), prices: { native: 2000 } });
    expect(r.cause).toBe("key");
    expect(r.losses.map((l) => l.token).sort()).toEqual(["native", TOKEN].sort());
    expect(r.usdComplete).toBe(false);
    expect(r.totalUsd).toBe(2000);
  });

  it("reports nothing found instead of inventing a story", () => {
    const r = buildAutopsy({ chainId: 1, victim: VICTIM, outgoing: [approveTx], transfers: [transfer({ from: RECEIVER, to: VICTIM })], drainTxs: [] });
    expect(r.found).toBe(false);
    expect(r.events).toEqual([]);
    expect(r.totalUsd).toBeNull();
  });

  it("ignores junk: zero-value spoof transfers, malformed input, unparsable amounts", () => {
    const r = buildAutopsy({
      chainId: 1,
      victim: VICTIM,
      outgoing: [tx({ hash: h("6"), input: "0xzz" })],
      transfers: [transfer({ hash: h("7"), value: "0" }), transfer({ hash: h("8"), value: "not-a-number" })],
      drainTxs: [tx({ hash: h("8"), from: ATTACKER, input: "nonsense" })],
    });
    expect(r.losses).toEqual([]);
    expect(r.events).toEqual([]);
    expect(r.found).toBe(false);
  });

  it("finds the victim in a transaction's transfers", () => {
    expect(victimFromTransfers([{ from: VICTIM, to: RECEIVER }, { from: VICTIM, to: COLLECTOR }, { from: "0x0000000000000000000000000000000000000000", to: VICTIM }], ATTACKER)).toBe(VICTIM);
    expect(victimFromTransfers([], VICTIM.toUpperCase().replace("0X", "0x"))).toBe(VICTIM);
  });
});

describe("Protect RPC checks", () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const fee = { maxFeePerGas: 10n ** 9n, maxPriorityFeePerGas: 10n ** 8n, gas: 100_000n, nonce: 0 };
  const ctx = (p: Partial<Parameters<typeof judgeTx>[1]> = {}) => ({ chainId: 8453, blocked: () => false, hasCode: {}, sim: null, ...p });

  it("recovers the sender and forwards a plain send", async () => {
    const raw = await account.signTransaction({ ...fee, chainId: 8453, to: DEST, value: 1n });
    const f = await readRawTx(raw);
    expect(f.from).toBe(account.address);
    expect(f.hash).toBe(keccak256(raw));
    expect(judgeTx(f, ctx()).decision).toBe("forward");
  });

  it("blocks an approval to a personal wallet and explains why", async () => {
    const raw = await account.signTransaction({ ...fee, chainId: 8453, to: TOKEN, data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [ATTACKER, maxUint256] }) });
    const f = await readRawTx(raw);
    expect(f.grantees).toEqual([ATTACKER]);
    const v = judgeTx(f, ctx({ hasCode: { [ATTACKER]: false } }));
    expect(v.decision).toBe("block");
    expect(rejectMessage(v, "https://morblet.test/")).toMatch(/^Morblet Protect blocked this transaction: .*personal wallet.* Details: https:\/\/morblet.test\/protect$/);
    expect(judgeTx(f, ctx({ hasCode: { [ATTACKER]: true } })).decision).toBe("forward");
  });

  it("lets revokes through even to a personal wallet", async () => {
    const raw = await account.signTransaction({ ...fee, chainId: 8453, to: TOKEN, data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [ATTACKER, 0n] }) });
    expect(judgeTx(await readRawTx(raw), ctx({ hasCode: { [ATTACKER]: false } })).decision).toBe("forward");
  });

  it("blocks reported scam addresses anywhere in the call", async () => {
    const raw = await account.signTransaction({ ...fee, chainId: 8453, to: TOKEN, data: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [ATTACKER, 5n] }) });
    const v = judgeTx(await readRawTx(raw), ctx({ blocked: (a) => a === ATTACKER }));
    expect(v.decision).toBe("block");
    expect(v.reasons[0]).toMatch(/reported scam address/);
  });

  it("blocks a transaction signed for another chain", async () => {
    const raw = await account.signTransaction({ ...fee, chainId: 1, to: DEST, value: 1n });
    expect(judgeTx(await readRawTx(raw), ctx()).reasons[0]).toMatch(/chain 1/);
  });

  it("blocks an EIP-7702 delegation to unknown code", async () => {
    const authorization = await account.signAuthorization({ chainId: 8453, address: DRAINER, nonce: 1 });
    const raw = await account.signTransaction({ ...fee, chainId: 8453, to: account.address, authorizationList: [authorization], type: "eip7702" });
    const f = await readRawTx(raw);
    expect(f.delegates).toEqual([DRAINER]);
    expect(judgeTx(f, ctx()).decision).toBe("block");
  });

  it("blocks what the simulation shows: an approval granted to a wallet", async () => {
    const raw = await account.signTransaction({ ...fee, chainId: 8453, to: DRAINER, data: "0x12345678" });
    const sim = { ok: true, changes: [], approvals: [{ token: TOKEN, standard: "erc20" as const, spender: ATTACKER, amount: "1" }] };
    expect(judgeTx(await readRawTx(raw), ctx({ sim, hasCode: { [ATTACKER.toLowerCase()]: false } })).decision).toBe("block");
  });

  it.each([["not hex"], [""], ["0x"], ["0x1234"], [12345], [null], ["0x" + "f".repeat(300_000)]])("refuses malformed input %#", async (bad) => {
    await expect(readRawTx(bad)).rejects.toBeInstanceOf(RawTxError);
  });

  it("refuses an unsigned transaction", async () => {
    const { serializeTransaction } = await import("viem");
    const unsigned = serializeTransaction({ ...fee, chainId: 8453, to: DEST, value: 1n, type: "eip1559" });
    await expect(readRawTx(unsigned)).rejects.toBeInstanceOf(RawTxError);
  });
});

describe("Skill Watch", () => {
  const report = (verdict: ScanReport["verdict"], sev: ("danger" | "warning")[]): Pick<ScanReport, "verdict" | "findings" | "filesScanned"> => ({
    verdict,
    filesScanned: 10,
    findings: sev.map((s, i) => ({ rule: `${s}-${i}`, severity: s, title: "", detail: "", file: "a", line: 1, excerpt: "" })),
  });
  const at = new Date("2026-12-01T00:00:00Z");

  it("turns a scan into a snapshot", () => {
    const s = snapshotOf(report("review", ["warning"]), at);
    expect(s).toEqual({ at: at.toISOString(), verdict: "review", danger: 0, warning: 1, info: 0, files: 10, rules: ["warning-0"] });
  });

  it("flags a result that got worse", () => {
    const clear = snapshotOf(report("clear", []), at);
    const danger = snapshotOf(report("danger", ["danger"]), at);
    expect(isWorse(clear, danger)).toBe(true);
    expect(isWorse(danger, clear)).toBe(false);
    expect(watchStatus(danger, clear).state).toBe("worse");
    expect(watchStatus(clear, danger).state).toBe("clear");
    expect(watchStatus(null, null, "GitHub answered 404").state).toBe("error");
  });

  it("draws a badge that escapes its text and uses the given colors", () => {
    const colors = { labelBg: "L", labelText: "T", clear: "C", review: "R", danger: "D", muted: "M", ink: "I" };
    const svg = badgeSvg("worse", colors, `<script>"x"&`);
    expect(svg).toContain('fill="D"');
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;&quot;x&quot;&amp;");
    expect(badgeSvg("clear", colors)).toContain("no findings");
  });

  it("accepts only safe ids", () => {
    for (const ok of ["anthropic-skills", "mcp-servers", "a1"]) expect(WATCH_ID.test(ok)).toBe(true);
    for (const bad of ["", "../etc", "A", "x.svg", "-x", "a b", "a".repeat(65)]) expect(WATCH_ID.test(bad)).toBe(false);
  });

  it("compares runs by verdict and danger count only", () => {
    const a: WatchSnapshot = { at: "", verdict: "review", danger: 0, warning: 2, info: 0, files: 1, rules: ["x"] };
    expect(isWorse(a, { ...a, warning: 1 })).toBe(false);
    expect(isWorse(a, { ...a, danger: 1, verdict: "danger" })).toBe(true);
  });
});

describe("Sweeper Rescue plan", () => {
  const base: RescueInput = {
    chainId: 1,
    compromised: VICTIM,
    destination: DEST,
    sponsor: RECEIVER,
    compromisedNonce: 7,
    sponsorNonce: 0,
    sponsorBalance: 10n ** 17n,
    baseFee: 10n ** 9n,
    priorityFee: 2n * 10n ** 9n,
    delegated: false,
    revokes: [{ kind: "erc20", token: TOKEN, spender: DRAINER }],
    tokens: [{ token: TOKEN, symbol: "USDC", decimals: 6, balance: 5_000_000n }],
  };

  it("orders the bundle: fund, revoke, move tokens, refund, with the right nonces", () => {
    const p = planRescue(base);
    expect(p.ok).toBe(true);
    expect(p.txs.map((t) => t.kind)).toEqual(["fund", "revoke", "token", "refund"]);
    expect(p.txs.map((t) => [t.signer, t.nonce])).toEqual([["sponsor", 0], ["compromised", 7], ["compromised", 8], ["sponsor", 1]]);
    const maxFee = 2n * 10n ** 9n + 2n * 10n ** 9n;
    expect(p.maxFeePerGas).toBe(maxFee);
    const ownGas = p.txs.filter((t) => t.signer === "compromised").reduce((n, t) => n + t.gas, 0n);
    expect(p.funding).toBe(ownGas * maxFee);
    expect(p.txs[0]!.value).toBe(p.funding);
    expect(p.refund + p.sponsorCost).toBe(base.sponsorBalance);
    expect(p.txs[2]!.data).toBe(encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [DEST, 5_000_000n] }));
  });

  it("clears sweeper code first when the wallet is delegated, and shifts the wallet's nonces", () => {
    const p = planRescue({ ...base, delegated: true });
    expect(p.txs[0]).toMatchObject({ kind: "clear-delegation", signer: "sponsor", nonce: 0, authorizationNonce: 7 });
    expect(p.txs.filter((t) => t.signer === "compromised").map((t) => t.nonce)).toEqual([8, 9]);
  });

  it("uses gas estimates with a buffer", () => {
    const p = planRescue({ ...base, gas: { revokes: [50_000n], tokens: [60_000n] } });
    expect(p.txs.find((t) => t.kind === "revoke")!.gas).toBe(65_000n);
    expect(p.txs.find((t) => t.kind === "token")!.gas).toBe(78_000n);
  });

  it("refuses chains without a private relay, bad addresses, same wallets, and a short sponsor", () => {
    expect(rescueRelay(1)?.name).toBe("Flashbots");
    for (const chainId of [8453, 42161, 10, 4663]) expect(planRescue({ ...base, chainId }).ok).toBe(false);
    expect(planRescue({ ...base, destination: "0x123" }).error).toMatch(/destination/);
    expect(planRescue({ ...base, destination: VICTIM }).ok).toBe(false);
    expect(planRescue({ ...base, sponsor: VICTIM }).ok).toBe(false);
    expect(planRescue({ ...base, tokens: [], revokes: [] }).ok).toBe(false);
    expect(planRescue({ ...base, tokens: [{ token: TOKEN, balance: 0n }] }).ok).toBe(false);
    const short = planRescue({ ...base, sponsorBalance: 1000n });
    expect(short.ok).toBe(false);
    expect(short.error).toMatch(/sponsor needs at least/);
  });

  it("revokes Permit2 allowances through Permit2", () => {
    const p = planRescue({ ...base, revokes: [{ kind: "permit2", token: TOKEN, spender: DRAINER }] });
    expect(p.txs.find((t) => t.kind === "revoke")!.to.toLowerCase()).toBe(PERMIT2);
  });

  it("signs the relay header over the exact body", async () => {
    const key = privateKeyToAccount(generatePrivateKey());
    const body = bundleBody("eth_sendBundle", ["0x01"], 100n);
    expect(JSON.parse(body)).toEqual({ jsonrpc: "2.0", id: 1, method: "eth_sendBundle", params: [{ txs: ["0x01"], blockNumber: "0x64" }] });
    const message = flashbotsMessage(body);
    expect(message).toBe(keccak256(stringToHex(body)));
    const sig = await key.signMessage({ message });
    expect(await recoverMessageAddress({ message, signature: sig })).toBe(key.address);
    expect(isFlashbotsHeader(`${key.address}:${sig}`)).toBe(true);
    expect(isFlashbotsHeader("nope")).toBe(false);
  });

  it("checks relay bodies before forwarding", () => {
    expect(checkRelayBody(bundleBody("eth_callBundle", ["0xab"], 5n))).toEqual({ ok: true, method: "eth_callBundle" });
    for (const bad of [
      "{",
      JSON.stringify({ method: "eth_sendRawTransaction", params: [{ txs: ["0x01"], blockNumber: "0x1" }] }),
      JSON.stringify({ method: "eth_sendBundle", params: [{ txs: [], blockNumber: "0x1" }] }),
      JSON.stringify({ method: "eth_sendBundle", params: [{ txs: ["zz"], blockNumber: "0x1" }] }),
      JSON.stringify({ method: "eth_sendBundle", params: [{ txs: ["0x01"], blockNumber: 1 }] }),
      JSON.stringify([{ method: "eth_sendBundle" }]),
      "x".repeat(600_000),
      42,
    ]) {
      expect(checkRelayBody(bad).ok).toBe(false);
    }
  });
});
