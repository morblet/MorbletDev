import "server-only";
import { chainById, delegateFromCode, judgeTx, parseSimulation, RawTxError, readRawTx, simulateParams, type ProtectVerdict, type RawTxFacts, type SimResult } from "@morblet/core";
import { BadRequest } from "./http";
import { publicClient, rpcRequest, RpcAnswerError } from "./rpc";
import { scamList } from "./scamList";

export interface Inspection {
  facts: RawTxFacts;
  verdict: ProtectVerdict;
}

/** Runs every Protect check on a signed transaction. Sends nothing. */
export async function inspectRawTx(chainId: number, raw: unknown): Promise<Inspection> {
  const chain = chainById(chainId);
  if (!chain) throw new BadRequest("Unsupported chain.");
  let facts: RawTxFacts;
  try {
    facts = await readRawTx(raw);
  } catch (e) {
    if (e instanceof RawTxError) throw new BadRequest(e.message);
    throw e;
  }

  const lookups = [...new Set([...facts.grantees, ...facts.addresses])].slice(0, 20);
  const [list, codes, sim] = await Promise.all([
    scamList(),
    Promise.all(
      lookups.map(async (a) => {
        try {
          const code = await publicClient(chainId).getCode({ address: a as `0x${string}` });
          // A wallet with EIP-7702 code is still a personal wallet.
          return [a, !!code && code !== "0x" && !delegateFromCode(code)] as const;
        } catch {
          return null;
        }
      }),
    ),
    facts.to && (facts.chainId === null || facts.chainId === chainId)
      ? rpcRequest(chainId, "eth_simulateV1", simulateParams({ from: facts.from as `0x${string}`, to: facts.to as `0x${string}`, value: facts.value, data: facts.data }))
          .then((r): SimResult | null => parseSimulation(r, facts.from))
          .catch((e): SimResult | null => (e instanceof RpcAnswerError ? { ok: false, revert: e.message, changes: [], approvals: [] } : null))
      : Promise.resolve(null),
  ]);

  const hasCode: Record<string, boolean> = {};
  for (const c of codes) if (c) hasCode[c[0]] = c[1];
  const verdict = judgeTx(facts, { chainId, blocked: (a) => !!list?.set.has(a.toLowerCase()), hasCode, sim, nativeSymbol: chain.viem.nativeCurrency.symbol });
  if (!list) verdict.notes.push("The scam address list was unavailable, so no address was compared with it.");
  return { facts, verdict };
}
