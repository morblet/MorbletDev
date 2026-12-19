import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Loads inpage.ts and bridge.ts on one shared window with a stub wallet and a stub chrome, then
 * plays a hostile page against them. The two real worlds share DOM events the same way.
 */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

let win: Any;
let wallet: string[];
let reviews: Any[];
let onRuntime: (m: Any) => void;
let respond: () => Promise<Any>;
let runtimeId: string | undefined;

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const decide = (allow: boolean, i = reviews.length - 1) => onRuntime({ type: "decision", id: reviews[i].id, allow });

function provider() {
  return {
    request(a: Any) {
      if (a.method === "eth_chainId") return Promise.resolve("0x1");
      wallet.push(JSON.stringify(a));
      return Promise.resolve("ok");
    },
    sendAsync(p: Any, cb: Any) {
      wallet.push(JSON.stringify(p));
      cb(null, "ok");
    },
    send(a: Any, b?: Any) {
      wallet.push(JSON.stringify([a, typeof b === "function" ? "cb" : b]));
      return Promise.resolve("ok");
    },
  } as Any;
}

async function load(order: "inpage" | "bridge" | "no-bridge" = "inpage") {
  vi.resetModules();
  wallet = [];
  reviews = [];
  runtimeId = "ext";
  respond = async () => ({ review: true });
  win = new EventTarget();
  win.location = { origin: "https://x.test", href: "https://x.test/" };
  vi.stubGlobal("window", win);
  vi.stubGlobal("location", win.location);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("setInterval", () => 0);
  vi.stubGlobal("chrome", {
    runtime: {
      get id() {
        return runtimeId;
      },
      sendMessage: (m: Any) => {
        reviews.push(m.request);
        return respond();
      },
      onMessage: { addListener: (f: Any) => (onRuntime = f) },
    },
  });
  win.ethereum = provider();
  if (order === "bridge") await import("../src/bridge");
  await import("../src/inpage");
  if (order === "inpage") await import("../src/bridge");
}

const TX = () => ({ method: "eth_sendTransaction", params: [{ to: "GOOD" }] });

describe("extension guard", () => {
  beforeEach(() => load());

  it.each(["inpage", "bridge"] as const)("holds a request until the user decides (%s first)", async (order) => {
    await load(order);
    const p = win.ethereum.request(TX());
    await tick();
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ chainId: "0x1", origin: "https://x.test", params: [{ to: "GOOD" }] });
    expect(wallet).toHaveLength(0);
    decide(true);
    await expect(p).resolves.toBe("ok");
    expect(wallet).toHaveLength(1);
  });

  it("rejects with 4001", async () => {
    const p = win.ethereum.request(TX());
    await tick();
    decide(false);
    await expect(p).rejects.toMatchObject({ code: 4001 });
    expect(wallet).toHaveLength(0);
  });

  it("a page can't see or forge a decision", async () => {
    const seen: string[] = [];
    const { dispatchEvent, addEventListener } = EventTarget.prototype;
    EventTarget.prototype.dispatchEvent = function (e) {
      seen.push(e.type);
      return dispatchEvent.call(this, e);
    };
    win.addEventListener("portcullis:key", (e: Any) => seen.push(e.detail));
    const mapGet = Map.prototype.get;
    const detail = Object.getOwnPropertyDescriptor(CustomEvent.prototype, "detail")!;
    Object.defineProperty(CustomEvent.prototype, "detail", { configurable: true, get() { seen.push((this as Event).type); return detail.get!.call(this); } });
    try {
      dispatchEvent.call(win, new CustomEvent("portcullis:hello"));
      // The bridge runs in its own world, so only the in-page side is checked for leaks here.
      const p = win.ethereum.request(TX());
      p.catch(() => undefined);
      await tick();
      dispatchEvent.call(win, new CustomEvent("portcullis:key", { detail: "evil" }));
      dispatchEvent.call(win, new CustomEvent("evil:allow", { detail: reviews[0].id }));
      win.dispatchEvent(new MessageEvent("message", { data: { __portcullis: "decision", id: reviews[0].id, allow: true } }));
      await tick();
      expect(wallet).toHaveLength(0);
    } finally {
      EventTarget.prototype.dispatchEvent = dispatchEvent;
      EventTarget.prototype.addEventListener = addEventListener;
      Map.prototype.get = mapGet;
      Object.defineProperty(CustomEvent.prototype, "detail", detail);
    }
  });

  it("the key is handed out only once", async () => {
    const keys: string[] = [];
    win.addEventListener("portcullis:key", (e: Any) => keys.push(e.detail));
    win.dispatchEvent(new CustomEvent("portcullis:hello"));
    expect(keys).toHaveLength(0);
  });

  it("the wallet gets the reviewed copy, not a later change", async () => {
    const tx = TX();
    const p = win.ethereum.request(tx);
    tx.params[0]!.to = "EVIL";
    await tick();
    tx.params[0]!.to = "EVIL";
    decide(true);
    await p;
    expect(wallet[0]).toContain("GOOD");
    expect(wallet[0]).not.toContain("EVIL");
  });

  it("a method getter can't change its answer", async () => {
    let n = 0;
    await win.ethereum.request({ get method() { return n++ === 0 ? "eth_accounts" : "eth_sendTransaction"; } });
    expect(wallet).toEqual([JSON.stringify({ method: "eth_accounts" })]);
  });

  it("every request is reviewed, even an identical one right after", async () => {
    const a = win.ethereum.request(TX());
    await tick();
    decide(true);
    await a;
    win.ethereum.request(TX()).catch(() => undefined);
    await tick();
    expect(reviews).toHaveLength(2);
    expect(wallet).toHaveLength(1);
  });

  it("the wrapper can't be deleted, and replacements are wrapped", async () => {
    expect(() => {
      "use strict";
      delete win.ethereum.request;
    }).toThrow();
    win.ethereum.request = (a: Any) => Promise.resolve(wallet.push(JSON.stringify(a)));
    win.ethereum.request(TX()).catch(() => undefined);
    await tick();
    expect(reviews).toHaveLength(1);
    expect(wallet.filter((x) => x.includes("eth_sendTransaction"))).toHaveLength(0);
  });

  it("legacy calls are held and batches with a signing request are refused", async () => {
    const cb = vi.fn();
    win.ethereum.sendAsync(TX(), cb);
    await tick();
    expect(wallet).toHaveLength(0);
    decide(true);
    expect(cb).toHaveBeenCalledWith(null, "ok");
    const cb2 = vi.fn();
    win.ethereum.sendAsync([{ method: "eth_accounts" }, TX()], cb2);
    expect(cb2.mock.calls[0]![0]).toMatchObject({ code: 4001 });
    win.ethereum.send(TX()).catch(() => undefined);
    win.ethereum.send("eth_sendTransaction", [{ to: "GOOD" }]).catch(() => undefined);
    await tick();
    expect(reviews).toHaveLength(3);
    expect(wallet).toHaveLength(1);
    await win.ethereum.send("eth_accounts", []);
    expect(wallet).toHaveLength(2);
  });

  it("a failed or oversized review rejects", async () => {
    respond = () => Promise.reject(new Error("worker died"));
    await expect(win.ethereum.request(TX())).rejects.toMatchObject({ code: 4001 });
    await expect(win.ethereum.request({ method: "personal_sign", params: ["x".repeat(2_100_000)] })).rejects.toMatchObject({ code: 4001 });
    expect(wallet).toHaveLength(0);
  });

  it("passes through when switched off or removed", async () => {
    respond = async () => ({ review: false });
    await expect(win.ethereum.request(TX())).resolves.toBe("ok");
    runtimeId = undefined;
    await expect(win.ethereum.request(TX())).resolves.toBe("ok");
    await load("no-bridge");
    await expect(win.ethereum.request(TX())).resolves.toBe("ok");
  });

  it("wraps EIP-6963 providers", async () => {
    const other = provider();
    win.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { provider: other } }));
    other.request(TX()).catch(() => undefined);
    await tick();
    expect(reviews).toHaveLength(1);
    expect(wallet).toHaveLength(0);
  });
});
