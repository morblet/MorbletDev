import { readFileSync, existsSync } from "node:fs";
import { Command, Option } from "commander";
import pc from "picocolors";
import { generatePrivateKey } from "viem/accounts";
import { isHex, type Hex } from "viem";
import { analyzeLink, chainById, computeSafeTx, explain, formatExact, scanFiles, type Verdict } from "@morblet/core";
import { loadGithub, loadLocal } from "./sources";
import { printExplanation, printLink, printSafe, printScan } from "./print";
import { home, listPending, policyPath, readPending, vaultAddress, vaultExists, writeDefaultPolicy, writeVault } from "./store";
import { executePending, rejectPending, walletInfo } from "./warden";
import { runMcp } from "./mcp";
import { ask, hidden } from "./prompt";
import { VERSION } from "./version";
import { env, setEnv } from "./env";

const EXIT: Record<Verdict, number> = { clear: 0, review: 1, danger: 2 };

function fail(e: unknown): never {
  console.error(pc.red((e as Error).message ?? String(e)));
  process.exit(3);
}

function readInput(arg: string): string {
  if (arg === "-") return readFileSync(0, "utf8");
  if (arg.startsWith("@")) return readFileSync(arg.slice(1), "utf8");
  return arg;
}

const program = new Command();
program
  .name("morblet")
  .description("Security for wallets and the agents that use them.")
  .version(VERSION)
  .showHelpAfterError();

program
  .command("scan")
  .description("Scan a skill, MCP server or repo for wallet-stealing and agent-hijacking code")
  .argument("<target>", "folder, file, or GitHub link (github.com/owner/repo[/tree/ref/path])")
  .option("--json", "print the report as JSON")
  .addOption(new Option("--fail-on <level>", "exit non-zero at this level").choices(["danger", "review", "never"]).default("danger"))
  .action(async (target: string, opts: { json?: boolean; failOn: "danger" | "review" | "never" }) => {
    try {
      const isGithub = /^(https?:\/\/)?(www\.)?github\.com\//i.test(target);
      if (!isGithub && !existsSync(target)) throw new Error(`Nothing at ${target}.`);
      const loaded = isGithub ? await loadGithub(target) : loadLocal(target);
      const report = scanFiles(loaded.files, { skippedLarge: loaded.skippedLarge, unreadDirs: loaded.unreadDirs, truncated: loaded.truncated });
      if (opts.json) console.log(JSON.stringify({ target: loaded.label, ...report }, null, 2));
      else printScan(report, loaded.label);
      const code = EXIT[report.verdict];
      if (opts.failOn === "never") process.exit(0);
      if (opts.failOn === "review") process.exit(code >= 1 ? code : 0);
      process.exit(code === 2 ? 2 : 0);
    } catch (e) {
      fail(e);
    }
  });

program
  .command("explain")
  .description("Explain calldata, a transaction, typed data, a 7702 authorization or a message before you sign")
  .argument("<input>", "the payload, @file to read a file, or - for stdin")
  .option("--to <address>", "contract the calldata is sent to")
  .option("--chain <id>", "chain id", (v) => Number(v))
  .option("--json", "print JSON")
  .action((input: string, opts: { to?: string; chain?: number; json?: boolean }) => {
    try {
      const e = explain(readInput(input), { to: opts.to, chainId: opts.chain });
      if (opts.json) console.log(JSON.stringify(e, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
      else printExplanation(e);
      process.exit(EXIT[e.verdict]);
    } catch (e) {
      fail(e);
    }
  });

program
  .command("safe-hash")
  .description("Compute a Safe transaction's hashes yourself and read what it does")
  .requiredOption("--chain <id>", "chain id", (v) => Number(v))
  .requiredOption("--safe <address>", "Safe address")
  .requiredOption("--to <address>", "transaction target")
  .requiredOption("--nonce <n>", "Safe nonce")
  .option("--safe-version <v>", "Safe contract version", "1.4.1")
  .option("--value <wei>", "value in wei", "0")
  .option("--data <hex>", "calldata", "0x")
  .option("--operation <0|1>", "0 call, 1 delegatecall", "0")
  .option("--safe-tx-gas <n>", "", "0")
  .option("--base-gas <n>", "", "0")
  .option("--gas-price <n>", "", "0")
  .option("--gas-token <address>", "", "0x0000000000000000000000000000000000000000")
  .option("--refund-receiver <address>", "", "0x0000000000000000000000000000000000000000")
  .option("--json", "print JSON")
  .action((o: Record<string, string> & { chain: number; json?: boolean }) => {
    try {
      if (!isHex(o.data)) throw new Error("--data must be 0x hex");
      if (o.operation !== "0" && o.operation !== "1") throw new Error("--operation must be 0 or 1");
      const big = (k: string, v: string) => {
        if (!/^\d+$/.test(v)) throw new Error(`--${k} must be a whole number`);
        return BigInt(v);
      };
      const r = computeSafeTx({
        chainId: o.chain,
        safe: o.safe!,
        version: o.safeVersion!,
        to: o.to!,
        value: big("value", o.value!),
        data: o.data as Hex,
        operation: Number(o.operation) as 0 | 1,
        safeTxGas: big("safe-tx-gas", o.safeTxGas!),
        baseGas: big("base-gas", o.baseGas!),
        gasPrice: big("gas-price", o.gasPrice!),
        gasToken: o.gasToken!,
        refundReceiver: o.refundReceiver!,
        nonce: big("nonce", o.nonce!),
      });
      if (o.json) console.log(JSON.stringify(r, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
      else printSafe(r);
      process.exit(EXIT[r.verdict]);
    } catch (e) {
      fail(e);
    }
  });

program
  .command("link")
  .description("Check a link for phishing patterns")
  .argument("<url>")
  .option("--json", "print JSON")
  .action((url: string, opts: { json?: boolean }) => {
    const r = analyzeLink(url);
    if (opts.json) console.log(JSON.stringify(r, null, 2));
    else printLink(r);
    process.exit(EXIT[r.verdict]);
  });

const warden = program.command("warden").description("A wallet for AI agents that follows your limits");

warden
  .command("init")
  .description("Create the Warden vault and a default policy")
  .option("--import", "import an existing private key instead of creating a new one")
  .action(async (opts: { import?: boolean }) => {
    try {
      if (vaultExists()) throw new Error(`A vault already exists in ${home()}.`);
      let pw = env("VAULT_PASSWORD");
      if (!pw) {
        pw = await hidden("Vault password (8+ characters): ");
        const again = await hidden("Repeat password: ");
        if (pw !== again) throw new Error("Passwords don't match.");
      }
      let key: Hex;
      if (opts.import) {
        const raw = await hidden("Private key (0x...): ");
        const k = raw.startsWith("0x") ? raw : `0x${raw}`;
        if (!/^0x[0-9a-fA-F]{64}$/.test(k)) throw new Error("That isn't a 32-byte hex private key.");
        key = k as Hex;
      } else {
        key = generatePrivateKey();
      }
      const address = writeVault(key, pw);
      writeDefaultPolicy();
      console.log(pc.green(`Warden wallet ready: ${address}`));
      console.log(pc.dim(`Vault:  ${home()}/vault.json (encrypted)`));
      console.log(pc.dim(`Policy: ${policyPath()}`));
      console.log("\nUse a fresh wallet with a small balance for agents. Fund it with only what the agent needs.");
    } catch (e) {
      fail(e);
    }
  });

warden
  .command("info")
  .description("Show the Warden wallet, chains and limits")
  .action(() => {
    try {
      console.log(JSON.stringify(walletInfo(), null, 2));
    } catch (e) {
      fail(e);
    }
  });

warden
  .command("mcp")
  .description("Run the Warden MCP server on stdio (needs MORBLET_VAULT_PASSWORD)")
  .action(async () => {
    try {
      await runMcp();
    } catch (e) {
      fail(e);
    }
  });

warden
  .command("pending")
  .description("List requests waiting for your approval")
  .action(() => {
    try {
      const items = listPending();
      if (!items.length) return console.log("Nothing waiting.");
      for (const p of items) console.log(`${pc.bold(p.id)}  ${p.kind}  ${p.summary}  ${pc.dim(`expires ${p.expiresAt}`)}`);
    } catch (e) {
      fail(e);
    }
  });

function showPending(id: string) {
  const p = readPending(id);
  console.log(`\n${pc.bold(`Request ${p.id}`)} (${p.kind}, ${p.status})`);
  console.log(p.summary);
  if (p.kind === "transaction") {
    const chain = chainById(Number(p.request.chainId));
    console.log(pc.dim(`  Chain  ${chain?.name ?? p.request.chainId}`));
    console.log(pc.dim(`  To     ${p.request.to}`));
    console.log(pc.dim(`  Value  ${formatExact(BigInt(String(p.request.value)), 18)} native coin`));
    console.log(pc.dim(`  Data   ${String(p.request.data).slice(0, 74)}${String(p.request.data).length > 74 ? "..." : ""}`));
    console.log(pc.dim(`  From   ${vaultAddress()}`));
  } else {
    const e = explain(String(p.kind === "message" ? p.request.message : p.request.typedData));
    console.log(pc.dim(`  ${e.title}: ${e.summary}`));
  }
  if (p.request.reason) console.log(`  Agent's reason: ${pc.italic(String(p.request.reason))}`);
  console.log(pc.yellow("\nHeld because:"));
  for (const r of p.reasons) console.log(pc.yellow(`  - ${r}`));
  return p;
}

warden
  .command("approve")
  .description("Review and approve a held request")
  .argument("<id>")
  .option("--yes", "skip the confirmation prompt")
  .action(async (id: string, opts: { yes?: boolean }) => {
    try {
      const p = showPending(id);
      if (p.status !== "pending") throw new Error(`Request is ${p.status}.`);
      if (!opts.yes) {
        const a = await ask(`\nType "approve" to sign this from ${vaultAddress()}: `);
        if (a !== "approve") return console.log("Nothing signed.");
      }
      if (!env("VAULT_PASSWORD")) setEnv("VAULT_PASSWORD", await hidden("Vault password: "));
      const done = await executePending(id);
      if (done.status === "approved") {
        console.log(pc.green(done.result?.hash ? `Sent: ${done.result.hash}` : "Signed. The agent can read the signature with pending_status."));
      } else {
        console.log(pc.red(`Failed: ${done.result?.error}`));
        process.exit(1);
      }
    } catch (e) {
      fail(e);
    }
  });

warden
  .command("reject")
  .description("Reject a held request")
  .argument("<id>")
  .action((id: string) => {
    try {
      rejectPending(id);
      console.log("Rejected. Nothing was signed.");
    } catch (e) {
      fail(e);
    }
  });

program.parseAsync().catch(fail);
