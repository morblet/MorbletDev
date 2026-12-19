import { describe, expect, it, vi } from "vitest";
import { checkRpcBody, RPC_ALLOWED, RPC_MAX_BATCH } from "../lib/server/rpcAllow";
import { clientIp, sharedCount, sharedStore, takeToken, type Bucket } from "../lib/server/limit";
import { githubUrlFrom, storeUrl, xHandleFrom } from "../lib/config";

const call = (method: string, id: unknown = 1) => ({ jsonrpc: "2.0", id, method, params: [] });

describe("/api/rpc read-only allowlist", () => {
  it("passes read methods, single and batched", () => {
    expect(checkRpcBody(call("eth_call")).ok).toBe(true);
    const r = checkRpcBody([call("eth_chainId", 1), call("eth_getBalance", 2), call("eth_getCode", 3)]);
    expect(r.ok && r.list).toHaveLength(3);
  });

  it.each([
    "eth_sendTransaction",
    "eth_sendRawTransaction",
    "eth_sign",
    "personal_sign",
    "eth_signTypedData_v4",
    "eth_signTransaction",
    "eth_accounts",
    "eth_requestAccounts",
    "wallet_sendCalls",
    "debug_traceTransaction",
    "admin_peers",
    "personal_unlockAccount",
    "eth_subscribe",
    "anvil_setBalance",
    "hardhat_impersonateAccount",
    "eth_getLogs",
  ])("refuses %s", (method) => {
    const r = checkRpcBody(call(method, 7));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.status === 200 && r.rpcError).toEqual({ jsonrpc: "2.0", id: 7, error: { code: -32601, message: `Method not allowed: ${method}` } });
  });

  it("refuses a whole batch when one call is not allowed", () => {
    const r = checkRpcBody([call("eth_chainId", 1), call("eth_sendRawTransaction", 2)]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.status === 200 && r.rpcError.id).toBe(2);
  });

  it("refuses malformed bodies", () => {
    for (const bad of [null, 42, "eth_call", {}, { method: 5 }, [null], [{}]]) expect(checkRpcBody(bad).ok).toBe(false);
  });

  it("caps batch size and refuses empty batches", () => {
    expect(checkRpcBody(Array.from({ length: RPC_MAX_BATCH }, (_, i) => call("eth_blockNumber", i))).ok).toBe(true);
    const big = checkRpcBody(Array.from({ length: RPC_MAX_BATCH + 1 }, (_, i) => call("eth_blockNumber", i)));
    expect(!big.ok && big.status).toBe(400);
    const empty = checkRpcBody([]);
    expect(!empty.ok && empty.status).toBe(400);
  });

  it("allows nothing that sends, signs or touches accounts", () => {
    for (const m of RPC_ALLOWED) {
      expect(m).toMatch(/^(eth|net)_/);
      expect(m).not.toMatch(/send|sign|account|unlock|subscribe|filter/i);
    }
  });
});

describe("rate limit", () => {
  it("token bucket allows perMinute, then refuses, then refills", () => {
    const b = new Map<string, Bucket>();
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) expect(takeToken(b, "k", 5, t0)).toBe(true);
    expect(takeToken(b, "k", 5, t0)).toBe(false);
    expect(takeToken(b, "other", 5, t0)).toBe(true);
    expect(takeToken(b, "k", 5, t0 + 12_000)).toBe(true); // one token back after 1/5 minute
    expect(takeToken(b, "k", 5, t0 + 12_000)).toBe(false);
  });

  it("reads the client address from the first x-forwarded-for entry", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }))).toBe("203.0.113.9");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBe("local");
  });

  it("uses a shared store only when an https URL and a token are set", () => {
    expect(sharedStore({})).toBeNull();
    expect(sharedStore({ UPSTASH_REDIS_REST_URL: "http://x", UPSTASH_REDIS_REST_TOKEN: "t" })).toBeNull();
    expect(sharedStore({ UPSTASH_REDIS_REST_URL: "https://x.upstash.io/", UPSTASH_REDIS_REST_TOKEN: "t" })).toEqual({ url: "https://x.upstash.io", token: "t" });
    expect(sharedStore({ KV_REST_API_URL: "https://kv.example", KV_REST_API_TOKEN: "t" })).toEqual({ url: "https://kv.example", token: "t" });
  });

  it("counts in a one-minute window and falls back (null) when the store fails", async () => {
    const store = { url: "https://kv.example", token: "t" };
    const ok = vi.fn(async (_u: unknown, init?: RequestInit) => {
      const cmds = JSON.parse(String(init?.body));
      expect(cmds[0][0]).toBe("INCR");
      expect(cmds[0][1]).toBe("rl:rpc:1.2.3.4:16");
      expect(cmds[1]).toEqual(["EXPIRE", cmds[0][1], "120"]);
      return new Response(JSON.stringify([{ result: 3 }, { result: 1 }]));
    });
    expect(await sharedCount(store, "rpc:1.2.3.4", 16 * 60_000 + 5, ok as unknown as typeof fetch)).toBe(3);
    expect(await sharedCount(store, "k", 0, (async () => new Response("no", { status: 500 })) as unknown as typeof fetch)).toBeNull();
    expect(await sharedCount(store, "k", 0, (async () => { throw new Error("down"); }) as unknown as typeof fetch)).toBeNull();
  });
});

describe("config parsers", () => {
  it("accepts an X handle in any common form and rejects the rest", () => {
    for (const v of ["morbletrun", "@morbletrun", "https://x.com/morbletrun", "https://twitter.com/morbletrun/", "x.com/morbletrun"]) {
      expect(xHandleFrom(v)).toBe(v === "x.com/morbletrun" ? "" : "morbletrun");
    }
    expect(xHandleFrom("")).toBe("");
    expect(xHandleFrom(undefined)).toBe("");
    expect(xHandleFrom("a_handle_that_is_too_long")).toBe("");
    expect(xHandleFrom("bad handle")).toBe("");
  });

  it("only takes store links on the real store hosts over https", () => {
    const chrome = /^chromewebstore\.google\.com$/;
    expect(storeUrl("https://chromewebstore.google.com/detail/morblet/abc", chrome)).toBe("https://chromewebstore.google.com/detail/morblet/abc");
    expect(storeUrl("http://chromewebstore.google.com/detail/x", chrome)).toBeNull();
    expect(storeUrl("https://chromewebstore.google.com.evil.example/detail/x", chrome)).toBeNull();
    expect(storeUrl("https://evil.example/?u=chromewebstore.google.com", chrome)).toBeNull();
    expect(storeUrl("", chrome)).toBeNull();
    expect(storeUrl(undefined, chrome)).toBeNull();
  });
});

describe("githubUrlFrom", () => {
  it("keeps github.com owner and owner/repo links", () => {
    expect(githubUrlFrom("https://github.com/morblet/MorbletDev")).toBe("https://github.com/morblet/MorbletDev");
    expect(githubUrlFrom(" https://github.com/morblet/MorbletDev/ ")).toBe("https://github.com/morblet/MorbletDev");
    expect(githubUrlFrom("https://www.github.com/morblet")).toBe("https://github.com/morblet");
  });

  it("hides anything else", () => {
    for (const v of ["", undefined, "http://github.com/morblet/MorbletDev", "https://gitlab.com/morblet/x", "https://github.com.evil.io/a/b", "https://github.com/a/b/tree/main", "javascript:alert(1)", "https://github.com/bad name/x"]) {
      expect(githubUrlFrom(v)).toBeNull();
    }
  });
});
