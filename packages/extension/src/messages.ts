/** Wallet methods Morblet checks before the wallet opens. */
export const WATCHED_METHODS = [
  "eth_sendTransaction",
  "eth_signTransaction",
  "wallet_sendCalls",
  "eth_signTypedData_v4",
  "eth_signTypedData_v3",
  "eth_signTypedData",
  "personal_sign",
  "eth_sign",
] as const;

export type WatchedMethod = (typeof WATCHED_METHODS)[number];

/** What the page asked the wallet to do, as caught in the page. */
export interface WalletRequest {
  id: string;
  method: WatchedMethod;
  params: unknown;
  origin: string;
  href: string;
  /** eth_chainId of the wallet at the time of the request, if it answered. */
  chainId: string | null;
  at: number;
}

/** Stored per request while its review window is open. */
export interface PendingReview extends WalletRequest {
  tabId: number;
  frameId: number;
  windowId?: number;
}

/** Window events for the one-time key exchange at document_start. */
export const KEY = "portcullis:key";
export const HELLO = "portcullis:hello";

/** Event names for one page, unguessable without the secret. */
export const channel = (secret: string) => ({
  ready: `${secret}:ready`,
  req: `${secret}:req`,
  ack: `${secret}:ack`,
  allow: `${secret}:allow`,
  reject: `${secret}:reject`,
});

export type RuntimeMessage = { type: "review"; request: WalletRequest } | { type: "decision"; id: string; allow: boolean };

export const reqKey = (id: string) => `req:${id}`;
export const winKey = (id: number) => `win:${id}`;
