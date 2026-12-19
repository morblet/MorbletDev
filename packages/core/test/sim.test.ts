import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { encodeAbiParameters, pad, toHex } from "viem";
import { explainSimulation, parseSimulation, simulateParams, tokensToLookUp, NATIVE } from "../src";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/sim-${name}.json`, import.meta.url), "utf8")).result;

const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const HOLDER = "0x37305B1cD40574E4C5Ce33f8e8306Be057fD7341";
const EXCHANGE = "0x28C6c06298d514Db089934071355E5743bf21d60";
const USDC_META = { [USDC.toLowerCase()]: { symbol: "USDC", decimals: 6 } };

const topic = (a: string) => pad(a as `0x${string}`, { size: 32 });
const T_TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const T_APPROVAL_ALL = "0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31";
const ME = "0x1000000000000000000000000000000000000001";
const THIEF = "0x9999999999999999999999999999999999999999";
const NFT = "0x5555555555555555555555555555555555555555";
const DAI = "0x6B175474E89094C44Da98b954EedeAC495271d0F";

const ok = (logs: unknown[]) => [{ calls: [{ status: "0x1", returnData: "0x", gasUsed: "0x5208", logs }] }];

describe("simulation", () => {
  it("builds eth_simulateV1 params without state overrides", () => {
    const [opts, block] = simulateParams({ from: ME, to: USDC, value: 10n, data: "0xabcd" }) as [Record<string, unknown>, string];
    expect(block).toBe("latest");
    expect(opts).toMatchObject({ traceTransfers: true, validation: false, blockStateCalls: [{ calls: [{ from: ME, to: USDC, value: "0xa", data: "0xabcd" }] }] });
    expect(JSON.stringify(opts)).not.toContain("stateOverrides");
  });

  it("reads a real USDC transfer (Ethereum mainnet)", () => {
    const sim = parseSimulation(fixture("transfer"), HOLDER);
    expect(sim.ok).toBe(true);
    expect(sim.changes).toEqual([{ asset: USDC, standard: "erc20", delta: "-1000000", counterparty: "0x3333333333333333333333333333333333333333", tokenId: undefined }]);
    expect(tokensToLookUp(sim)).toEqual([USDC]);
    const e = explainSimulation(sim, { tokens: USDC_META, chainId: 1 });
    expect(e.lines[0]!.text).toBe("You send 1 USDC to 0x3333…3333");
    expect(e.verdict).toBe("clear");
  });

  it("reads a real native ETH transfer", () => {
    const sim = parseSimulation(fixture("native"), EXCHANGE);
    expect(sim.changes).toHaveLength(1);
    expect(sim.changes[0]).toMatchObject({ standard: "native", delta: "-10000000000000000" });
    expect(explainSimulation(sim).lines[0]!.text).toContain("You send 0.01 ETH");
  });

  it("flags a real unlimited approval to an unknown address", () => {
    const sim = parseSimulation(fixture("approve"), EXCHANGE);
    expect(sim.approvals).toHaveLength(1);
    const e = explainSimulation(sim, { tokens: USDC_META, chainId: 1 });
    expect(e.lines[0]!.text).toContain("can spend unlimited USDC");
    expect(e.flags.map((f) => f.id)).toContain("sim-unlimited-approval");
    expect(e.verdict).toBe("review");
  });

  it("reports a real revert with its reason", () => {
    const sim = parseSimulation(fixture("revert"), EXCHANGE);
    expect(sim.ok).toBe(false);
    expect(sim.revert).toBe("Blacklistable: account is blacklisted");
    const e = explainSimulation(sim);
    expect(e.title).toBe("Would fail");
    expect(e.flags[0]!.id).toBe("sim-reverts");
  });

  it("flags setApprovalForAll as danger", () => {
    const sim = parseSimulation(ok([{ address: NFT, topics: [T_APPROVAL_ALL, topic(ME), topic(THIEF)], data: pad("0x1") }]), ME);
    const e = explainSimulation(sim);
    expect(e.verdict).toBe("danger");
    expect(e.flags[0]!.id).toBe("sim-approval-all");
  });

  it("flags several assets leaving with nothing back as danger", () => {
    const amount = encodeAbiParameters([{ type: "uint256" }], [5n * 10n ** 18n]);
    const sim = parseSimulation(
      ok([
        { address: DAI, topics: [T_TRANSFER, topic(ME), topic(THIEF)], data: amount },
        { address: NFT, topics: [T_TRANSFER, topic(ME), topic(THIEF), toHex(7n, { size: 32 })], data: "0x" },
        { address: NATIVE, topics: [T_TRANSFER, topic(ME), topic(THIEF)], data: amount },
      ]),
      ME,
    );
    expect(sim.changes.map((c) => c.standard).sort()).toEqual(["erc20", "erc721", "native"]);
    const e = explainSimulation(sim, { tokens: { [DAI.toLowerCase()]: { symbol: "DAI", decimals: 18 }, [NFT.toLowerCase()]: { name: "Punks" } } });
    expect(e.verdict).toBe("danger");
    expect(e.lines.map((l) => l.text)).toContain("You send Punks #7 to 0x9999…9999");
    expect(e.flags.map((f) => f.id)).toContain("sim-nothing-back");
  });

  it("nets a swap into one out and one in, and does not flag it", () => {
    const amt = (n: bigint) => encodeAbiParameters([{ type: "uint256" }], [n]);
    const sim = parseSimulation(
      ok([
        { address: DAI, topics: [T_TRANSFER, topic(ME), topic(THIEF)], data: amt(100n) },
        { address: USDC, topics: [T_TRANSFER, topic(THIEF), topic(ME)], data: amt(99n) },
      ]),
      ME,
    );
    const e = explainSimulation(sim);
    expect(e.lines.map((l) => l.direction)).toEqual(["out", "in"]);
    expect(e.verdict).toBe("clear");
  });

  it("says so when nothing moves", () => {
    const e = explainSimulation(parseSimulation(ok([]), ME));
    expect(e.title).toBe("No balance changes");
  });

  it("refuses an empty result instead of guessing", () => {
    expect(() => parseSimulation([], ME)).toThrow();
  });
});

describe("simulation batches", () => {
  it("runs several calls in one block and sums their changes", () => {
    const [opts] = simulateParams([{ from: ME, to: DAI, data: "0x01" }, { from: ME, to: USDC }]) as [{ blockStateCalls: { calls: unknown[] }[] }];
    expect(opts.blockStateCalls[0]!.calls).toHaveLength(2);
    const amt = encodeAbiParameters([{ type: "uint256" }], [10n]);
    const two = [{ calls: [ok([{ address: DAI, topics: [T_TRANSFER, topic(ME), topic(THIEF)], data: amt }])[0]!.calls[0], ok([{ address: DAI, topics: [T_TRANSFER, topic(ME), topic(THIEF)], data: amt }])[0]!.calls[0]] }];
    const sim = parseSimulation(two, ME);
    expect(sim.changes).toEqual([expect.objectContaining({ delta: "-20" })]);
  });

  it("names the failing call in a batch", () => {
    const sim = parseSimulation([{ calls: [{ status: "0x1", logs: [] }, { status: "0x0", returnData: "0x", error: { message: "execution reverted" } }] }], ME);
    expect(sim.ok).toBe(false);
    expect(sim.revert).toBe("call 2 of 2: execution reverted");
  });
});
