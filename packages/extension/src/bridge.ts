/**
 * Content script (isolated world). Passes requests from inpage.ts to the extension and the user's
 * decision back, over events named with a secret exchanged at document_start, before page scripts
 * run. The page doesn't know the secret, so it can't answer a review itself.
 */
import { channel, HELLO, KEY, WATCHED_METHODS, type RuntimeMessage, type WalletRequest } from "./messages";

const WATCHED = new Set<string>(WATCHED_METHODS);
/** Larger requests can't be stored for review, so they are rejected. */
const MAX_REQUEST_CHARS = 2_000_000;

let ch: ReturnType<typeof channel> | null = null;

const send = (type: string, detail?: string) => void window.dispatchEvent(new CustomEvent(type, { detail }));
const answer = (id: string, allow: boolean) => {
  if (ch) send(allow ? ch.allow : ch.reject, id);
};

function valid(r: unknown): r is WalletRequest {
  const x = r as WalletRequest;
  return !!x && typeof x.id === "string" && /^[0-9a-f-]{36}$/.test(x.id) && typeof x.method === "string" && WATCHED.has(x.method);
}

function onRequest(e: Event) {
  const json = (e as CustomEvent<unknown>).detail;
  if (typeof json !== "string") return;
  let request: WalletRequest;
  try {
    const r: unknown = JSON.parse(json);
    if (!valid(r)) return;
    request = { ...r, origin: location.origin, href: location.href.slice(0, 500) };
  } catch {
    return;
  }
  const { id } = request;
  // The extension was removed or reloaded under this page: it can't review, so don't block the wallet.
  if (!chrome.runtime?.id) return;
  send(ch!.ack, id);
  if (json.length > MAX_REQUEST_CHARS) return answer(id, false);
  // Any other failure is a rejection: a request nobody could review never passes.
  const failed = () => answer(id, !chrome.runtime?.id);
  try {
    chrome.runtime.sendMessage({ type: "review", request } satisfies RuntimeMessage).then((res: { review?: boolean } | undefined) => {
      if (!res) failed();
      else if (!res.review) answer(id, true);
    }, failed);
  } catch {
    failed();
  }
}

function onKey(e: Event) {
  const secret = (e as CustomEvent<unknown>).detail;
  if (ch || typeof secret !== "string") return;
  ch = channel(secret);
  window.removeEventListener(KEY, onKey);
  window.addEventListener(ch.req, onRequest);
  send(ch.ready);
}

window.addEventListener(KEY, onKey);
send(HELLO);

chrome.runtime.onMessage.addListener((m: RuntimeMessage) => {
  if (m?.type === "decision" && typeof m.id === "string") answer(m.id, !!m.allow);
});
