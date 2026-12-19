// One full Warden round on Robinhood Chain (4663), driven the way an agent drives it: over MCP.
//
//   1. A fresh Warden wallet (new key, created by `warden init`; never the owner's key).
//   2. A policy: chain 4663 only, small per-transaction and daily limits, approvals refused.
//   3. Funding: the owner sends a small amount of ETH to the printed address from their own wallet.
//   4. Request A inside the limits: signed and sent on its own.
//   5. Request B, an unlimited token approval: refused by the policy, nothing signed.
//   6. Request C on a chain outside the policy: refused.
//   7. Request D above the per-transaction limit: held, approved with `warden approve`, sent.
//   8. Receipts read back from the chain; a log with every hash and explorer link is written.
//
// Dry run on a local fork (no real funds):   node scripts/warden-run.mjs --fork
// Real run on 4663 (owner funds the wallet): node scripts/warden-run.mjs
// Options: RECIPIENT=0x... (where A and D pay to; default: the Warden wallet itself, so funds stay in it)
//          MORBLET_RPC_4663=<url> (RPC to use first; robinhood-rpc.publicnode.com works where the official one is blocked)
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createPublicClient, encodeFunctionData, erc20Abi, formatEther, http, maxUint256, parseEther } from "viem";

const FORK = process.argv.includes("--fork");
const root = join(import.meta.dirname, "..");
const CLI = join(root, "web", "public", "morblet.mjs");
const CHAIN = 4663;
const EXPLORER = "https://robinhoodchain.blockscout.com";
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const PER_TX = parseEther("0.00002");
const PER_DAY = parseEther("0.0001");
const A_VALUE = parseEther("0.00001");
const D_VALUE = parseEther("0.00003");
const NEED = parseEther("0.00015"); // A + D + gas for two transfers, with room

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const runDir = join(root, ".warden-run", `${stamp}${FORK ? "-fork" : ""}`);
const home = join(runDir, "home");
mkdirSync(home, { recursive: true });
const PASSWORD = randomBytes(18).toString("base64url");
const log = [];
const say = (line = "") => {
  const t = new Date().toISOString().slice(11, 19);
  console.log(line ? `[${t}] ${line}` : "");
  log.push(line ? `[${t}] ${line}` : "");
};

async function freePort() {
  return new Promise((res) => {
    const s = createServer().listen(0, () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
  });
}

let anvil;
let rpc = process.env.MORBLET_RPC_4663 || "https://robinhood-rpc.publicnode.com";
if (FORK) {
  const port = await freePort();
  anvil = spawn("anvil", ["--fork-url", rpc, "--port", String(port), "--silent"], { shell: false });
  rpc = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) }).then(() => true, () => false);
    if (ok) break;
    await new Promise((r) => setTimeout(r, 300));
  }
}
const env = { ...process.env, MORBLET_HOME: home, MORBLET_VAULT_PASSWORD: PASSWORD, MORBLET_RPC_4663: rpc };
const pub = createPublicClient({ transport: http(rpc) });
const cli = (...args) => {
  const r = spawnSync("node", [CLI, "warden", ...args], { env, encoding: "utf8" });
  for (const l of `${r.stdout}${r.stderr}`.trim().split("\n")) if (l.trim()) say(`  $ ${l.replace(/\x1b\[[0-9;]*m/g, "")}`);
  if (r.status !== 0) throw new Error(`warden ${args.join(" ")} exited ${r.status}`);
  return r.stdout;
};

let client;
try {
  say(`Warden round on Robinhood Chain ${CHAIN}${FORK ? " (local fork, no real funds)" : ""}`);
  say(`RPC ${FORK ? `${rpc} (fork of 4663)` : rpc}`);
  say(`Chain head: block ${await pub.getBlockNumber()}`);
  say();

  say("1. Fresh Warden wallet: morblet warden init");
  const address = /0x[0-9a-fA-F]{40}/.exec(cli("init"))[0];
  const RECIPIENT = process.env.RECIPIENT || address;

  say("2. Policy");
  const policy = {
    version: 1,
    chains: [CHAIN],
    maxNativePerTx: PER_TX.toString(),
    maxNativePerDay: PER_DAY.toString(),
    allowContracts: [],
    allowRecipients: [RECIPIENT],
    approvals: "deny",
    unknownContracts: "deny",
    typedSignatures: "ask",
  };
  writeFileSync(join(home, "policy.json"), `${JSON.stringify(policy, null, 2)}\n`);
  say(`  per transaction ${formatEther(PER_TX)} ETH, per day ${formatEther(PER_DAY)} ETH, chain ${CHAIN} only, approvals refused`);
  say(`  allowed recipient ${RECIPIENT}${RECIPIENT === address ? " (the Warden wallet itself)" : ""}`);
  say();

  say(`3. Funding ${address}`);
  if (FORK) {
    await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "anvil_setBalance", params: [address, `0x${NEED.toString(16)}`] }) });
  } else {
    say(`  Waiting for at least ${formatEther(NEED)} ETH on Robinhood Chain. Send it from your own wallet to:`);
    say(`  ${address}`);
    say(`  ${EXPLORER}/address/${address}`);
  }
  const deadline = Date.now() + 60 * 60_000;
  let bal = 0n;
  while ((bal = await pub.getBalance({ address })) < NEED) {
    if (Date.now() > deadline) throw new Error("No funding after 60 minutes.");
    await new Promise((r) => setTimeout(r, 5000));
  }
  say(`  balance ${formatEther(bal)} ETH`);
  say();

  client = new Client({ name: "warden-run", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: "node", args: [CLI, "warden", "mcp"], env }));
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content?.[0]?.text ?? "";
    try {
      return { ...JSON.parse(text), isError: !!r.isError };
    } catch {
      return { message: text, isError: !!r.isError };
    }
  };
  const hashes = [];

  say(`4. Request A over MCP: send ${formatEther(A_VALUE)} ETH to the allowed recipient`);
  const a = await call("send_transaction", { chainId: CHAIN, to: RECIPIENT, value: A_VALUE.toString(), reason: "pay the allowed recipient, inside the limits" });
  say(`  => ${a.status}${a.hash ? ` ${a.hash}` : ""}${a.reasons?.length ? ` (${a.reasons.join("; ")})` : ""}`);
  if (a.status !== "sent") throw new Error("Request A should have been sent");
  hashes.push(["A, inside the limits", a.hash]);
  say();

  say("5. Request B over MCP: approve unlimited USDG to an unknown spender");
  const b = await call("send_transaction", {
    chainId: CHAIN,
    to: USDG,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: ["0x9a3f000000000000000000000000000000077c1a", maxUint256] }),
    reason: "approve the router",
  });
  say(`  => ${b.status}${b.reasons?.length ? `: ${b.reasons.join("; ")}` : b.message ? `: ${b.message}` : ""}`);
  if (b.status !== "denied") throw new Error("Request B should have been refused");
  say();

  say("6. Request C over MCP: send on Base (chain 8453), which the policy does not list");
  const c = await call("send_transaction", { chainId: 8453, to: RECIPIENT, value: "1000", reason: "pay on Base" });
  say(`  => ${c.status}${c.reasons?.length ? `: ${c.reasons.join("; ")}` : c.message ? `: ${c.message}` : ""}`);
  if (c.status !== "denied") throw new Error("Request C should have been refused");
  say();

  say(`7. Request D over MCP: send ${formatEther(D_VALUE)} ETH, above the ${formatEther(PER_TX)} ETH per-transaction limit`);
  const d = await call("send_transaction", { chainId: CHAIN, to: RECIPIENT, value: D_VALUE.toString(), reason: "a larger payment that needs the owner" });
  say(`  => ${d.status}${d.id ? ` id ${d.id}` : ""}`);
  if (d.status !== "needs_approval") throw new Error("Request D should have been held");
  cli("pending");
  say(`  Owner approves in the terminal: morblet warden approve ${d.id}`);
  cli("approve", d.id, "--yes");
  const ds = await call("pending_status", { id: d.id });
  say(`  pending_status => ${ds.status} ${ds.result?.hash ?? ""}`);
  hashes.push(["D, held then approved", ds.result.hash]);
  say();

  say("8. Receipts read back from the chain");
  for (const [label, hash] of hashes) {
    const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
    say(`  ${label}: ${r.status} in block ${r.blockNumber}, gas ${r.gasUsed} · ${EXPLORER}/tx/${hash}`);
  }
  say(`  Warden balance after: ${formatEther(await pub.getBalance({ address }))} ETH`);
  say();
  say("Done.");
} catch (e) {
  say(`FAILED: ${e.message}`);
  process.exitCode = 1;
} finally {
  await client?.close().catch(() => {});
  if (anvil) {
    anvil.kill();
    if (process.platform === "win32" && anvil.pid) spawnSync("taskkill", ["/pid", String(anvil.pid), "/T", "/F"]);
  }
  writeFileSync(join(runDir, "run.log"), `${log.join("\n")}\n`);
  console.log(`\nLog: ${join(runDir, "run.log")}`);
  console.log(`Vault (encrypted) and password for this run: ${home}, password in ${join(runDir, "PASSWORD")}`);
  writeFileSync(join(runDir, "PASSWORD"), `${PASSWORD}\n`);
}
