import { parseAbi, zeroAddress } from "viem";
import { PERMIT2, formatAmount, isUnlimited, shortAddress, type ApprovalKind } from "@morblet/core";

export interface ApprovalRow {
  kind: ApprovalKind;
  token: string;
  spender: string;
  tokenId?: string;
  allowance: string;
  expiration?: number;
  tokenSymbol?: string;
  tokenName?: string;
  tokenDecimals?: number;
  spenderLabel?: string;
  spenderType: "eoa" | "contract-verified" | "contract-unverified" | "unknown";
  spenderName?: string;
  risk: "danger" | "warning" | "info";
  reasons: string[];
  lastBlock: number;
  lastTime?: number;
  txHash?: string;
}

const ERC20 = parseAbi(["function approve(address spender, uint256 amount) returns (bool)"]);
const ERC721 = parseAbi(["function approve(address to, uint256 tokenId)", "function setApprovalForAll(address operator, bool approved)"]);
const P2 = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]);

/** The contract call that removes one approval. */
export function revokeCall(a: ApprovalRow) {
  const spender = a.spender as `0x${string}`;
  const token = a.token as `0x${string}`;
  switch (a.kind) {
    case "erc20":
      return { address: token, abi: ERC20, functionName: "approve", args: [spender, 0n] } as const;
    case "nft-all":
      return { address: token, abi: ERC721, functionName: "setApprovalForAll", args: [spender, false] } as const;
    case "nft-single":
      return { address: token, abi: ERC721, functionName: "approve", args: [zeroAddress, BigInt(a.tokenId ?? "0")] } as const;
    case "permit2":
      // Amount 0 with expiration 0 makes the allowance expire now.
      return { address: PERMIT2 as `0x${string}`, abi: P2, functionName: "approve", args: [token, spender, 0n, 0] } as const;
  }
}

export function allowanceText(a: ApprovalRow): string {
  if (a.kind === "nft-all") return "Every item";
  if (a.kind === "nft-single") return `Item #${a.tokenId ?? "?"}`;
  const raw = BigInt(a.allowance);
  if (isUnlimited(raw, a.kind === "permit2" ? 160 : 256)) return "Unlimited";
  if (a.tokenDecimals === undefined) return `${raw.toString()} units`;
  return formatAmount(raw, a.tokenDecimals);
}

/** Airdropped scam tokens put links and bait in their names. Moving them only wastes gas. */
export function looksLikeSpam(symbol: string | undefined): boolean {
  if (!symbol) return false;
  return symbol.length > 20 || /(https?:|www\.|t\.me|\.(com|io|xyz|org|net|dev|app|me|live|site|top|vip|gift|cc|ly)\b|claim|visit|reward|airdrop|voucher|\bfree\b)/i.test(symbol);
}

export function tokenText(a: ApprovalRow): string {
  const name = a.tokenSymbol ?? a.tokenName;
  if (!name) return "Unknown token";
  return looksLikeSpam(name) ? `Spam token ${shortAddress(a.token)}` : name;
}

export function kindText(k: ApprovalKind): string {
  return { erc20: "Token", "nft-all": "NFT collection", "nft-single": "NFT", permit2: "Permit2" }[k];
}

export function walletError(e: unknown): string {
  const m = (e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? String(e);
  if (/rejected|denied|cancel/i.test(m)) return "Cancelled in wallet.";
  if (/insufficient funds/i.test(m)) return "Not enough ETH for gas.";
  return m.length > 160 ? `${m.slice(0, 160)}…` : m;
}
