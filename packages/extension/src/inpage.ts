/**
 * Runs in the page (MAIN world) at document_start. Wraps every injected wallet provider so that
 * signature and transaction requests wait for the Morblet review before they reach the wallet.
 * The wallet receives exactly the copy that was reviewed, and still asks you to confirm.
 *
 * Page scripts share this world, so everything used to decide is captured here, before any of them
 * run, and the channel to the content script is keyed with a secret they never see. A page that
 * talks to a wallet's own content script directly, without the provider, is out of reach from here.
 */
import { channel, HELLO, KEY, WATCHED_METHODS, type WalletRequest, type WatchedMethod } from "./messages";

type Args = { method: string; params?: unknown };
type Fn = (...a: unknown[]) => unknown;
type Provider = Record<string, unknown> & { providers?: unknown[] };

// ---------- Captured before the page can replace them ----------

const apply = Reflect.apply;
const defineProperty = Object.defineProperty;
const getDescriptor = Object.getOwnPropertyDescriptor;
const isArray = Array.isArray;
const stringify = JSON.stringify;
const parse = JSON.parse;
const NativePromise = Promise;
const NativeEvent = CustomEvent;
const NativeError = Error;
const later = setTimeout.bind(window);
const now = Date.now;
const listen = window.addEventListener.bind(window);
const unlisten = window.removeEventListener.bind(window);
const dispatch = window.dispatchEvent.bind(window);
const random = crypto.getRandomValues.bind(crypto);
/** Not crypto.randomUUID: that one is missing on http pages. */
function uuid(): string {
  const bytes = random(new Uint8Array(18));
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += HEX[bytes[i]! >> 4]! + HEX[bytes[i]! & 15]!;
  return s;
}
const HEX = "0123456789abcdef";
const loc = window.location;
const readDetail = getDescriptor(CustomEvent.prototype, "detail")!.get!;
const { has: weakHas, add: weakAdd } = WeakSet.prototype;

const WATCHED: Record<string, true> = Object.create(null) as Record<string, true>;
for (const m of WATCHED_METHODS) WATCHED[m] = true;
const patched = new WeakSet<object>();
const isPatched = (o: object) => apply(weakHas, patched, [o]) as boolean;
const detailOf = (e: Event) => apply(readDetail, e, []) as unknown;
const send = (type: string, detail?: string) => void dispatch(new NativeEvent(type, { detail }));

// ---------- Channel to the content script ----------

const secret = uuid();
const ch = channel(secret);
let linked = false;

function offerKey() {
  if (!linked) send(KEY, secret);
}
listen(ch.ready, () => {
  linked = true;
  unlisten(HELLO, offerKey);
});
listen(HELLO, offerKey);
offerKey();

/** Null prototype: lookups can't be redirected through a patched prototype. */
const pending = Object.create(null) as Record<string, { acked: boolean; decide: (allow: boolean) => void } | undefined>;

listen(ch.ack, (e) => {
  const p = pending[detailOf(e) as string];
  if (p) p.acked = true;
});
listen(ch.allow, (e) => pending[detailOf(e) as string]?.decide(true));
listen(ch.reject, (e) => pending[detailOf(e) as string]?.decide(false));

// ---------- Review ----------

function rejection(message = "Morblet: you rejected this request."): Error {
  const err = new NativeError(message) as Error & { code: number };
  err.code = 4001;
  return err;
}

/** One serialized copy of a request. What is reviewed and what the wallet gets both come from it. */
function snapshot(args: Args, method: string): string {
  return stringify({ ...args, method }, (_k, v: unknown) => (typeof v === "bigint" ? `0x${v.toString(16)}` : v));
}

/** The request being handed to the wallet right now, so a nested legacy call inside it isn't reviewed twice. */
let passing: string | null = null;

/** Calls `allowed` with the reviewed copy, or `denied`. Uses no promises: pages can patch those. */
function review(json: string, method: string, chainCall: (a: Args) => unknown, allowed: (copy: Args) => void, denied: (e: Error) => void) {
  if (passing === json) return allowed(parse(json) as Args);

  let asked = false;
  const ask = (chainId: string | null) => {
    if (asked) return;
    asked = true;
    const id = uuid();
    const copy = parse(json) as Args;
    const request: WalletRequest = { id, method: method as WatchedMethod, params: copy.params ?? null, origin: loc.origin, href: loc.href, chainId, at: now() };
    const entry = {
      acked: false,
      decide: (allow: boolean) => {
        if (!pending[id]) return;
        delete pending[id];
        if (!allow) return denied(rejection());
        allowed(parse(json) as Args);
      },
    };
    pending[id] = entry;
    send(ch.req, stringify(request));
    // Events are delivered synchronously: no answer by now means no extension behind this page.
    if (!entry.acked && pending[id]) entry.decide(true);
  };

  later(() => ask(null), 800);
  try {
    const p = chainCall({ method: "eth_chainId" }) as Promise<unknown>;
    p.then(
      (v) => ask(typeof v === "string" || typeof v === "number" ? `${v}` : null),
      () => ask(null),
    );
  } catch {
    ask(null);
  }
}

/** Runs the wallet's own function while `passing` marks the request as already reviewed. */
function handOver(json: string, fn: () => unknown): unknown {
  const before = passing;
  passing = json;
  try {
    return fn();
  } finally {
    passing = before;
  }
}

// ---------- Providers ----------

/** Reads `method` once and pins it, so a getter can't answer differently to the wallet. */
function pin(args: unknown): { args: Args; method: string; watched: boolean } | null {
  if (!args || typeof args !== "object" || isArray(args)) return null;
  const method = `${(args as Args).method}`;
  return { args: args as Args, method, watched: WATCHED[method] === true };
}

function wrapRequest(provider: Provider, original: Fn): Fn {
  const call = (a: Args) => apply(original, provider, [a]);
  return (raw: unknown) => {
    const p = pin(raw);
    if (!p) return apply(original, provider, [raw]);
    if (!p.watched) return call({ ...p.args, method: p.method });
    return new NativePromise((resolve, reject) => {
      let json: string;
      try {
        json = snapshot(p.args, p.method);
      } catch {
        return reject(rejection("Morblet: this request can't be read."));
      }
      review(json, p.method, call, (copy) => {
        try {
          resolve(handOver(json, () => call(copy)));
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  };
}

/** sendAsync(payload, cb) and send(payload, cb). */
function wrapCallback(provider: Provider, original: Fn, chainCall: (a: Args) => unknown): Fn {
  return (payload: unknown, cb: unknown) => {
    if (isArray(payload)) {
      for (let i = 0; i < payload.length; i++) {
        const item = pin(payload[i]);
        if (item?.watched) {
          const err = rejection("Morblet: send signing requests one at a time.");
          if (typeof cb === "function") return (cb as Fn)(err);
          throw err;
        }
      }
      // Copied, so the list can't change after the check above.
      return apply(original, provider, [parse(stringify(payload)), cb]);
    }
    const p = pin(payload);
    if (!p) return apply(original, provider, [payload, cb]);
    if (!p.watched) return apply(original, provider, [{ ...p.args, method: p.method }, cb]);
    const fail = (e: Error) => (typeof cb === "function" ? (cb as Fn)(e) : undefined);
    let json: string;
    try {
      json = snapshot(p.args, p.method);
    } catch {
      return fail(rejection("Morblet: this request can't be read."));
    }
    review(json, p.method, chainCall, (copy) => void handOver(json, () => apply(original, provider, [copy, cb])), fail);
    return undefined;
  };
}

function patch(p: unknown) {
  if (!p || typeof p !== "object" || isPatched(p)) return;
  const provider = p as Provider;
  if (typeof provider.request !== "function") return;
  apply(weakAdd, patched, [p]);

  const original = provider.request as Fn;
  const chainCall = (a: Args) => apply(original, provider, [a]);
  const request = wrapRequest(provider, original);
  define(provider, "request", request, (fn) => wrapRequest(provider, fn));

  if (typeof provider.sendAsync === "function") {
    const wrap = (fn: Fn) => wrapCallback(provider, fn, chainCall);
    define(provider, "sendAsync", wrap(provider.sendAsync as Fn), wrap);
  }

  if (typeof provider.send === "function") {
    const wrap = (fn: Fn): Fn => {
      const withCallback = wrapCallback(provider, fn, chainCall);
      return (a: unknown, b?: unknown) => {
        // send(method, params) returns a promise.
        if (typeof a === "string") return WATCHED[a] ? request({ method: a, params: b }) : apply(fn, provider, [a, b]);
        if (typeof b === "function" || isArray(a)) return withCallback(a, b);
        const item = pin(a);
        if (!item) return apply(fn, provider, [a, b]);
        return item.watched ? request(a) : apply(fn, provider, [{ ...item.args, method: item.method }, b]);
      };
    };
    define(provider, "send", wrap(provider.send as Fn), wrap);
  }

  // Some wallets expose several providers on one object.
  if (isArray(provider.providers)) for (let i = 0; i < provider.providers.length; i++) patch(provider.providers[i]);
}

/** Can't be deleted or redefined by the page; a new value assigned later is wrapped too. */
function define(obj: Provider, key: string, value: Fn, wrap: (fn: Fn) => Fn) {
  let current: unknown = value;
  try {
    defineProperty(obj, key, {
      configurable: false,
      enumerable: true,
      get: () => current,
      set: (v: unknown) => {
        current = typeof v === "function" && v !== current ? wrap(v as Fn) : v;
      },
    });
  } catch {
    try {
      obj[key] = value;
    } catch {
      /* frozen provider: leave it alone */
    }
  }
}

const w = window as unknown as { ethereum?: unknown };

function scan() {
  patch(w.ethereum);
}

// Catch window.ethereum whenever a wallet sets it, if the property is still free.
try {
  const desc = getDescriptor(window, "ethereum");
  if (!desc || desc.configurable) {
    let current: unknown = desc && "value" in desc ? desc.value : desc?.get?.call(window);
    defineProperty(window, "ethereum", {
      configurable: true,
      enumerable: true,
      get: () => current,
      set: (v: unknown) => {
        current = v;
        patch(v);
      },
    });
    patch(current);
  }
} catch {
  /* fall back to scanning */
}

// EIP-6963: wallets announce their providers; patch each one before the page receives it.
listen("eip6963:announceProvider", (e: Event) => patch((detailOf(e) as { provider?: unknown } | null)?.provider), true);
listen("ethereum#initialized", scan);
document.addEventListener("DOMContentLoaded", scan);
listen("load", scan);
let ticks = 0;
const timer = setInterval(() => {
  scan();
  if (++ticks > 20) clearInterval(timer);
}, 500);
scan();
