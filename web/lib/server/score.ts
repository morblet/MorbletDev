import "server-only";
import { getAddress } from "viem";
import { securityScore, type SecurityScore } from "@morblet/core";
import { getApprovals } from "./approvals";
import { getPoisonReport } from "./history";

export interface ScoreResult extends SecurityScore {
  chainId: number;
  address: string;
  source: string;
  txsChecked: number;
  checkedAt: number;
}

/** Wallet Security Score from the same reads as Wallet Health and Poison Guard. */
export async function getScore(chainId: number, owner: string): Promise<ScoreResult> {
  const address = getAddress(owner);
  const [poison, approvals] = await Promise.all([getPoisonReport(chainId, address).catch(() => null), getApprovals(chainId, address)]);
  const s = securityScore({
    approvals: approvals.approvals,
    delegate: approvals.delegate,
    lookalikes: poison ? poison.lookalikes.length : null,
    historyComplete: approvals.historyComplete,
    unreadable: approvals.unreadable,
    chainId,
    nowSec: Math.floor(Date.now() / 1000),
  });
  return { ...s, chainId, address, source: approvals.source, txsChecked: approvals.txsChecked, checkedAt: Date.now() };
}
