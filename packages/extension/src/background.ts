/**
 * Service worker. Opens one review window per request and turns a closed window into a rejection.
 * Pending requests live in chrome.storage.session, so nothing is lost if the worker restarts.
 */
import { reqKey, winKey, type PendingReview, type RuntimeMessage, type WalletRequest } from "./messages";

const MAX_OPEN_PER_TAB = 3;

async function enabled(): Promise<boolean> {
  const { enabled } = await chrome.storage.local.get("enabled");
  return enabled !== false;
}

async function openCount(tabId: number): Promise<number> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all).filter(([k, v]) => k.startsWith("req:") && (v as PendingReview).tabId === tabId).length;
}

async function startReview(request: WalletRequest, sender: chrome.runtime.MessageSender): Promise<{ review: boolean }> {
  const tabId = sender.tab?.id;
  if (tabId === undefined || !(await enabled())) return { review: false };
  if ((await openCount(tabId)) >= MAX_OPEN_PER_TAB) {
    // A page flooding requests gets them rejected rather than a wall of windows.
    void chrome.tabs.sendMessage(tabId, { type: "decision", id: request.id, allow: false } satisfies RuntimeMessage, { frameId: sender.frameId ?? 0 });
    return { review: true };
  }
  const taken = await chrome.storage.session.get(reqKey(request.id));
  if (taken[reqKey(request.id)]) throw new Error("Duplicate request id");
  const pending: PendingReview = { ...request, tabId, frameId: sender.frameId ?? 0 };
  await chrome.storage.session.set({ [reqKey(request.id)]: pending });

  const width = 440;
  const height = 720;
  let left: number | undefined;
  let top: number | undefined;
  try {
    const current = sender.tab?.windowId !== undefined ? await chrome.windows.get(sender.tab.windowId) : undefined;
    if (current?.left !== undefined && current.width !== undefined) left = Math.max(0, current.left + current.width - width - 16);
    if (current?.top !== undefined) top = current.top + 72;
  } catch {
    /* default placement */
  }
  const win = await chrome.windows.create({ url: chrome.runtime.getURL(`review.html?id=${encodeURIComponent(request.id)}`), type: "popup", width, height, left, top, focused: true });
  if (win?.id !== undefined) await chrome.storage.session.set({ [reqKey(request.id)]: { ...pending, windowId: win.id }, [winKey(win.id)]: request.id });
  return { review: true };
}

chrome.runtime.onMessage.addListener((msg: RuntimeMessage, sender, sendResponse) => {
  if (msg?.type !== "review" || sender.id !== chrome.runtime.id || !sender.tab) return;
  startReview(msg.request, sender).then(sendResponse, async () => {
    // No review window could be shown: reject instead of letting the request through unseen.
    sendResponse({ review: true });
    await chrome.storage.session.remove(reqKey(msg.request.id)).catch(() => undefined);
    void chrome.tabs.sendMessage(sender.tab!.id!, { type: "decision", id: msg.request.id, allow: false } satisfies RuntimeMessage, { frameId: sender.frameId ?? 0 }).catch(() => undefined);
  });
  return true;
});

// Closing the review window without choosing counts as Reject.
chrome.windows.onRemoved.addListener(async (windowId) => {
  const key = winKey(windowId);
  const { [key]: id } = await chrome.storage.session.get(key);
  if (typeof id !== "string") return;
  const { [reqKey(id)]: pending } = await chrome.storage.session.get(reqKey(id));
  await chrome.storage.session.remove([key, reqKey(id)]);
  if (pending) {
    const p = pending as PendingReview;
    void chrome.tabs.sendMessage(p.tabId, { type: "decision", id, allow: false } satisfies RuntimeMessage, { frameId: p.frameId }).catch(() => undefined);
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const { enabled } = await chrome.storage.local.get("enabled");
  if (enabled === undefined) await chrome.storage.local.set({ enabled: true });
});
