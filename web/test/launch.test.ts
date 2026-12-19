import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { encodeFunctionData, maxUint256, parseAbi } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { checkProtectCall, PROTECT_FORWARD } from "../lib/server/protectRpc";

const FLAGS = ["NEXT_PUBLIC_FEATURE_AUTOPSY", "NEXT_PUBLIC_FEATURE_PROTECT_RPC", "NEXT_PUBLIC_FEATURE_SCORE", "NEXT_PUBLIC_FEATURE_SKILL_WATCH"];
const ATTACKER = "0x4444444444444444444444444444444444444444";
const TOKEN = "0x2222222222222222222222222222222222222222";
const ERC20 = parseAbi(["function approve(address spender, uint256 amount)"]);

let ip = 0;
/** A fresh client address per request so the per-IP rate limits never interfere between tests. */
function req(url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) {
  return new NextRequest(`http://localhost${url}`, { method: init?.method ?? "GET", body: init?.body, headers: { "x-forwarded-for": `10.0.${Math.floor(++ip / 250)}.${ip % 250}`, ...init?.headers } });
}
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });

function setFlags(on: boolean) {
  for (const f of FLAGS) vi.stubEnv(f, on ? "1" : "");
}

/** Fake upstreams: JSON-RPC by method, the scam list, the relay. Records what was sent. */
function fakeNetwork(opts: { code?: string; scam?: string[] } = {}) {
  const calls: { url: string; body?: string; headers?: Headers }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = typeof init?.body === "string" ? init.body : undefined;
      calls.push({ url, body, headers: new Headers(init?.headers) });
      if (url.includes("scam-database")) return new Response(JSON.stringify(opts.scam ?? ["0x9999999999999999999999999999999999999999"]), { status: 200 });
      const one = (r: { id?: unknown; method?: string }) => {
        if (r.method === "eth_getCode") return { jsonrpc: "2.0", id: r.id, result: opts.code ?? "0x" };
        if (r.method === "eth_simulateV1") return { jsonrpc: "2.0", id: r.id, error: { code: -32601, message: "method not found" } };
        if (r.method === "eth_chainId") return { jsonrpc: "2.0", id: r.id, result: "0x2105" };
        if (r.method === "eth_sendRawTransaction") return { jsonrpc: "2.0", id: r.id, result: "0xfeed" };
        return { jsonrpc: "2.0", id: r.id, result: null };
      };
      const parsed = body ? JSON.parse(body) : {};
      return new Response(JSON.stringify(Array.isArray(parsed) ? parsed.map(one) : one(parsed)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("flags off: every launch API answers 404", () => {
  beforeEach(() => setFlags(false));

  it.each([
    ["autopsy", async () => (await import("../app/api/autopsy/route")).GET(req("/api/autopsy?chain=1&target=0x1111111111111111111111111111111111111111"))],
    ["score", async () => (await import("../app/api/score/route")).GET(req("/api/score?chain=1&address=0x1111111111111111111111111111111111111111"))],
    ["protect check", async () => (await import("../app/api/protect/check/route")).POST(req("/api/protect/check", { method: "POST", body: "{}" }))],
    ["protect rpc POST", async () => (await import("../app/rpc/[chain]/route")).POST(req("/rpc/base", { method: "POST", body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}' }), params({ chain: "base" }))],
    ["protect rpc GET", async () => (await import("../app/rpc/[chain]/route")).GET()],
    ["protect rpc OPTIONS", async () => (await import("../app/rpc/[chain]/route")).OPTIONS()],
    ["watch list", async () => (await import("../app/api/watch/route")).GET()],
    ["watch entry", async () => (await import("../app/api/watch/[id]/route")).GET(req("/api/watch/anthropic-skills"), params({ id: "anthropic-skills" }))],
    ["watch cron", async () => (await import("../app/api/watch/cron/route")).GET(req("/api/watch/cron"))],
    ["badge", async () => (await import("../app/badge/[file]/route")).GET(req("/badge/anthropic-skills.svg"), params({ file: "anthropic-skills.svg" }))],
  ])("%s", async (_name, call) => {
    const calls = fakeNetwork();
    const res = await call();
    expect(res.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe("flags on: input is checked before anything leaves the server", () => {
  beforeEach(() => setFlags(true));

  it("autopsy refuses bad chains and targets", async () => {
    const calls = fakeNetwork();
    const { GET } = await import("../app/api/autopsy/route");
    for (const url of ["/api/autopsy?chain=1&target=hello", "/api/autopsy?chain=1&target=0x1234", "/api/autopsy?chain=56&target=0x1111111111111111111111111111111111111111", "/api/autopsy?chain=1&target=<script>"]) {
      const res = await GET(req(url));
      expect(res.status).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });

  it("score refuses a bad address", async () => {
    const calls = fakeNetwork();
    const { GET } = await import("../app/api/score/route");
    expect((await GET(req("/api/score?chain=1&address=0xnot"))).status).toBe(400);
    expect((await GET(req("/api/score?chain=999&address=0x1111111111111111111111111111111111111111"))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("protect check blocks an approval to a personal wallet without broadcasting", async () => {
    const calls = fakeNetwork({ code: "0x" });
    const account = privateKeyToAccount(generatePrivateKey());
    const raw = await account.signTransaction({ chainId: 8453, nonce: 0, gas: 60_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, to: TOKEN, data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [ATTACKER, maxUint256] }) });
    const { POST } = await import("../app/api/protect/check/route");
    const res = await POST(req("/api/protect/check", { method: "POST", body: JSON.stringify({ chainId: 8453, raw }) }));
    const j = await res.json();
    expect(res.status).toBe(200);
    expect(j.verdict.decision).toBe("block");
    expect(j.from).toBe(account.address);
    expect(calls.some((c) => c.body?.includes("eth_sendRawTransaction"))).toBe(false);
  });

  it("protect check refuses junk", async () => {
    fakeNetwork();
    const { POST } = await import("../app/api/protect/check/route");
    for (const body of ["not json", JSON.stringify({ chainId: 8453, raw: "0xdeadbeef" }), JSON.stringify({ chainId: 1234, raw: "0x00" }), JSON.stringify({ chainId: 8453 })]) {
      expect((await POST(req("/api/protect/check", { method: "POST", body }))).status).toBe(400);
    }
  });
});

describe("Protect RPC endpoint", () => {
  beforeEach(() => setFlags(true));
  const rpc = async (chain: string, body: string) => {
    const { POST } = await import("../app/rpc/[chain]/route");
    const res = await POST(req(`/rpc/${chain}`, { method: "POST", body }), params({ chain }));
    return { status: res.status, cors: res.headers.get("access-control-allow-origin"), json: await res.json() };
  };

  it("forwards reads and allows any origin", async () => {
    const calls = fakeNetwork();
    const r = await rpc("base", JSON.stringify({ jsonrpc: "2.0", id: 7, method: "eth_chainId", params: [] }));
    expect(r.json).toEqual({ jsonrpc: "2.0", id: 7, result: "0x2105" });
    expect(r.cors).toBe("*");
    expect(calls.length).toBeGreaterThan(0);
  });

  it("accepts the chain id as well as the key, and 404s unknown chains", async () => {
    fakeNetwork();
    expect((await rpc("8453", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId" }))).json.result).toBe("0x2105");
    expect((await rpc("bsc", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId" }))).status).toBe(404);
  });

  it("refuses dangerous methods, wide log queries, junk and oversized batches", async () => {
    const calls = fakeNetwork();
    for (const m of ["eth_sign", "personal_unlockAccount", "debug_traceTransaction", "admin_peers", "eth_sendTransaction", "anvil_setBalance"]) {
      const r = await rpc("base", JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: [] }));
      expect(r.json.error.code).toBe(-32601);
    }
    const logs = await rpc("base", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ fromBlock: "0x0", toBlock: "latest" }] }));
    expect(logs.json.error.code).toBe(-32602);
    expect((await rpc("base", "{oops")).json.error.code).toBe(-32700);
    const batch = await rpc("base", JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "eth_chainId" }))));
    expect(batch.json.error.code).toBe(-32600);
    expect(calls).toHaveLength(0);
  });

  it("refuses a draining transaction with a JSON-RPC error that says why, and never sends it", async () => {
    const calls = fakeNetwork({ code: "0x" });
    const account = privateKeyToAccount(generatePrivateKey());
    const raw = await account.signTransaction({ chainId: 8453, nonce: 0, gas: 60_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, to: TOKEN, data: encodeFunctionData({ abi: ERC20, functionName: "approve", args: [ATTACKER, maxUint256] }) });
    const r = await rpc("base", JSON.stringify({ jsonrpc: "2.0", id: 3, method: "eth_sendRawTransaction", params: [raw] }));
    expect(r.json.error.code).toBe(-32003);
    expect(r.json.error.message).toMatch(/^Morblet Protect blocked this transaction: .*personal wallet/);
    expect(calls.some((c) => c.body?.includes("eth_sendRawTransaction"))).toBe(false);
  });

  it("forwards a plain transfer to the chain", async () => {
    const calls = fakeNetwork({ code: "0x" });
    const account = privateKeyToAccount(generatePrivateKey());
    const raw = await account.signTransaction({ chainId: 8453, nonce: 0, gas: 21_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, to: ATTACKER, value: 1n });
    const r = await rpc("base", JSON.stringify({ jsonrpc: "2.0", id: 4, method: "eth_sendRawTransaction", params: [raw] }));
    expect(r.json).toEqual({ jsonrpc: "2.0", id: 4, result: "0xfeed" });
    expect(calls.some((c) => c.body?.includes("eth_sendRawTransaction"))).toBe(true);
  });

  it("blocks a transfer to a reported scam address", async () => {
    fakeNetwork({ scam: [ATTACKER] });
    const account = privateKeyToAccount(generatePrivateKey());
    const raw = await account.signTransaction({ chainId: 8453, nonce: 0, gas: 21_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, to: ATTACKER, value: 1n });
    const r = await rpc("base", JSON.stringify({ jsonrpc: "2.0", id: 5, method: "eth_sendRawTransaction", params: [raw] }));
    expect(r.json.error.message).toMatch(/reported scam address/);
  });

  it("call checks", () => {
    expect(checkProtectCall({ method: "eth_getLogs", params: [{ fromBlock: "0x10", toBlock: "0x20" }] }).ok).toBe(true);
    expect(checkProtectCall({ method: "eth_getLogs", params: [{ blockHash: "0x" + "a".repeat(64) }] }).ok).toBe(true);
    expect(checkProtectCall({ method: "eth_getLogs", params: [{ fromBlock: "0x0", toBlock: "0xffffff" }] }).ok).toBe(false);
    expect(checkProtectCall({ method: "eth_getLogs", params: [{ fromBlock: "0x20", toBlock: "0x10" }] }).ok).toBe(false);
    expect(checkProtectCall({ method: "eth_sendRawTransaction", params: [] }).ok).toBe(false);
    expect(checkProtectCall({ method: "eth_call", params: "x" }).ok).toBe(false);
    expect(checkProtectCall({ method: "eth_accounts" })).toEqual({ ok: true, kind: "local" });
    for (const m of PROTECT_FORWARD) expect(m).not.toMatch(/sign|unlock|debug|admin|personal|sendTransaction/i);
  });
});

describe("Skill Watch routes", () => {
  beforeEach(() => setFlags(true));

  it("serves a badge for a listed entry and 404s anything else", async () => {
    fakeNetwork();
    const { GET } = await import("../app/badge/[file]/route");
    const ok = await GET(req("/badge/anthropic-skills.svg"), params({ file: "anthropic-skills.svg" }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toMatch(/image\/svg\+xml/);
    expect(await ok.text()).toMatch(/^<svg .*scanned by Morblet/);
    for (const file of ["nope.svg", "../etc.svg", "anthropic-skills.png", "ANTHROPIC-SKILLS.svg", "anthropic-skills.svg.svg"]) {
      expect((await GET(req(`/badge/${file}`), params({ file }))).status).toBe(404);
    }
  });

  it("lists entries with their first recorded scan", async () => {
    fakeNetwork();
    const { GET } = await import("../app/api/watch/route");
    const j = await (await GET()).json();
    expect(j.entries.length).toBeGreaterThanOrEqual(10);
    expect(j.entries[0].status.current.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("404s an id that is not on the list without scanning", async () => {
    const calls = fakeNetwork();
    const { GET } = await import("../app/api/watch/[id]/route");
    expect((await GET(req("/api/watch/evil"), params({ id: "evil" }))).status).toBe(404);
    expect((await GET(req("/api/watch/..%2F"), params({ id: "../" }))).status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it("cron needs the secret, then a store", async () => {
    fakeNetwork();
    const { GET } = await import("../app/api/watch/cron/route");
    expect((await GET(req("/api/watch/cron"))).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "s".repeat(32));
    expect((await GET(req("/api/watch/cron", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
    expect((await GET(req("/api/watch/cron", { headers: { authorization: `Bearer ${"s".repeat(32)}` } }))).status).toBe(503);
  });
});

