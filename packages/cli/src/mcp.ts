import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { check, parseTx, requestSignature, requestTx, walletInfo, type Outcome } from "./warden";
import { readPending, unlockVault } from "./store";
import { password } from "./warden";
import { VERSION } from "./version";

function text(obj: unknown, isError = false) {
  return { content: [{ type: "text" as const, text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }], isError };
}

function outcomeText(o: Outcome) {
  switch (o.status) {
    case "sent":
      return text({ status: "sent", summary: o.summary, hash: o.hash, explorer: o.explorer });
    case "signed":
      return text({ status: "signed", summary: o.summary, signature: o.signature });
    case "needs_approval":
      return text({
        status: "needs_approval",
        id: o.id,
        summary: o.summary,
        reasons: o.reasons,
        nextStep: `Tell the user exactly this: "Morblet Warden is holding a request (${o.summary}). To approve it, run: morblet warden approve ${o.id}". Then call pending_status with id ${o.id} after they confirm. Do not retry the request.`,
      });
    case "denied":
      return text({ status: "denied", summary: o.summary, reasons: o.reasons, nextStep: "Do not retry. Tell the user why it was blocked." }, true);
  }
}

const txShape = {
  chainId: z.number().int().positive().describe("EVM chain id, e.g. 8453 for Base, 4663 for Robinhood Chain"),
  to: z.string().describe("Recipient or contract address (0x...)"),
  value: z.string().optional().describe("Native coin amount in wei as a decimal string. Default 0."),
  data: z.string().optional().describe("Calldata as 0x hex. Omit for a plain transfer."),
};

export async function runMcp(): Promise<void> {
  // Fail fast if the vault can't be opened, so the agent sees a clear error.
  unlockVault(password());

  const server = new McpServer({ name: "morblet-warden", version: VERSION });

  server.registerTool(
    "wallet_info",
    { title: "Wallet info", description: "Address, allowed chains and spending limits of the Warden wallet.", inputSchema: {} },
    async () => text(walletInfo()),
  );

  server.registerTool(
    "check_transaction",
    {
      title: "Check a transaction",
      description: "Explains a transaction and says whether Warden would send it, ask the user, or block it. Signs nothing.",
      inputSchema: txShape,
    },
    async (args) => {
      try {
        const r = check(parseTx(args));
        return text({ decision: r.decision, summary: r.call?.summary, reasons: r.reasons, flags: r.call?.flags });
      } catch (e) {
        return text((e as Error).message, true);
      }
    },
  );

  server.registerTool(
    "send_transaction",
    {
      title: "Send a transaction",
      description:
        "Sends a transaction from the Warden wallet if the user's policy allows it. Otherwise it is held for the user to approve in their terminal, or blocked. Never ask the user for a private key.",
      inputSchema: { ...txShape, reason: z.string().describe("One sentence for the user: why this transaction is needed.") },
    },
    async ({ reason, ...args }) => {
      try {
        return outcomeText(await requestTx(args, reason));
      } catch (e) {
        return text((e as Error).message, true);
      }
    },
  );

  server.registerTool(
    "sign_message",
    {
      title: "Sign a message",
      description: "Signs a plain text message (e.g. sign-in). Raw hashes are refused.",
      inputSchema: { message: z.string(), reason: z.string() },
    },
    async ({ message, reason }) => {
      try {
        return outcomeText(await requestSignature("message", message, reason));
      } catch (e) {
        return text((e as Error).message, true);
      }
    },
  );

  server.registerTool(
    "sign_typed_data",
    {
      title: "Sign typed data",
      description: "Signs EIP-712 typed data (permits, orders) after the user approves it in their terminal.",
      inputSchema: { typedData: z.string().describe("EIP-712 JSON with domain, types, primaryType and message"), reason: z.string() },
    },
    async ({ typedData, reason }) => {
      try {
        return outcomeText(await requestSignature("typed-data", typedData, reason));
      } catch (e) {
        return text((e as Error).message, true);
      }
    },
  );

  server.registerTool(
    "pending_status",
    { title: "Pending request status", description: "Status of a request held for approval.", inputSchema: { id: z.string() } },
    async ({ id }) => {
      try {
        const p = readPending(id);
        return text({ id: p.id, status: p.status, summary: p.summary, result: p.result });
      } catch (e) {
        return text((e as Error).message, true);
      }
    },
  );

  await server.connect(new StdioServerTransport());
}
