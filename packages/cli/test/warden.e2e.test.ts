import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createPublicClient, encodeFunctionData, http, parseAbi } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const CLI = resolve(__dirname, "../dist/cli.js");
let PORT = 0;
let RPC = "";

/** A free local port, so a leftover anvil from an earlier run can never be reused by mistake. */
function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const srv = createServer();
    srv.once("error", fail);
    srv.listen(0, "127.0.0.1", () => {
      const p = (srv.address() as { port: number }).port;
      srv.close(() => ok(p));
    });
  });
}
const PASSWORD = "test-password-123";
const RECIPIENT = "0x00000000000000000000000000000000000000a1";
const STRANGER = "0x00000000000000000000000000000000000000b2";
const hasAnvil = spawnSync("anvil", ["--version"], { shell: true }).status === 0;

let anvil: ChildProcess | undefined;
let home = "";
let client: Client;

async function rpc(method: string, params: unknown[]) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return ((await r.json()) as { result: unknown }).result;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(name: string, args: Record<string, unknown>): Promise<Record<string, any>> {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  const t = r.content[0]!.text;
  try {
    return { ...(JSON.parse(t) as Record<string, unknown>), isError: r.isError };
  } catch {
    return { text: t, isError: r.isError };
  }
}

describe.skipIf(!hasAnvil)("Warden MCP end to end (anvil)", () => {
  const env = () => ({ ...process.env, MORBLET_HOME: home, MORBLET_VAULT_PASSWORD: PASSWORD, MORBLET_RPC_8453: RPC }) as Record<string, string>;

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "morblet-e2e-"));
    PORT = await freePort();
    RPC = `http://127.0.0.1:${PORT}`;
    // No shell, so killing the child really stops anvil.
    anvil = spawn("anvil", ["--chain-id", "8453", "--port", String(PORT), "--silent"], { shell: false });
    for (let i = 0; i < 50; i++) {
      try {
        if (await rpc("eth_chainId", [])) break;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    // Create the vault through the CLI, like a user would.
    const key = generatePrivateKey();
    const init = spawnSync("node", [CLI, "warden", "init"], { env: env(), encoding: "utf8" });
    expect(init.status, init.stderr).toBe(0);
    void key;
    const address = /0x[0-9a-fA-F]{40}/.exec(init.stdout)![0];
    await rpc("anvil_setBalance", [address, "0xDE0B6B3A7640000"]); // 1 ETH
    writeFileSync(
      join(home, "policy.json"),
      JSON.stringify({
        version: 1,
        chains: [8453],
        maxNativePerTx: "10000000000000000",
        maxNativePerDay: "50000000000000000",
        allowContracts: [],
        allowRecipients: [RECIPIENT],
        approvals: "ask",
        unknownContracts: "ask",
        typedSignatures: "ask",
      }),
    );
    client = new Client({ name: "e2e", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: "node", args: [CLI, "warden", "mcp"], env: env() }));
  }, 60_000);

  afterAll(async () => {
    await client?.close().catch(() => {});
    anvil?.kill();
    if (process.platform === "win32" && anvil?.pid) spawnSync("taskkill", ["/pid", String(anvil.pid), "/T", "/F"]);
    rmSync(home, { recursive: true, force: true });
  });

  it("lists tools", async () => {
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name).sort()).toEqual(["check_transaction", "pending_status", "send_transaction", "sign_message", "sign_typed_data", "wallet_info"]);
    const info = await call("wallet_info", {});
    expect(info.address).toMatch(/^0x/);
  });

  it("sends an allowed transfer on its own", async () => {
    const r = await call("send_transaction", { chainId: 8453, to: RECIPIENT, value: "1000000000000000", reason: "pay the test recipient" });
    expect(r.status).toBe("sent");
    const pub = createPublicClient({ transport: http(RPC) });
    await pub.waitForTransactionReceipt({ hash: r.hash as `0x${string}` });
    expect(await pub.getBalance({ address: RECIPIENT })).toBe(1_000_000_000_000_000n);
  });

  it("holds a transfer to an unknown address, then sends it after approval", async () => {
    const r = await call("send_transaction", { chainId: 8453, to: STRANGER, value: "2000", reason: "pay a stranger" });
    expect(r.status).toBe("needs_approval");
    const id = r.id as string;
    expect((await call("pending_status", { id })).status).toBe("pending");
    const approve = spawnSync("node", [CLI, "warden", "approve", id, "--yes"], { env: env(), encoding: "utf8" });
    expect(approve.status, approve.stderr + approve.stdout).toBe(0);
    const s = await call("pending_status", { id });
    expect(s.status).toBe("approved");
    const pub = createPublicClient({ transport: http(RPC) });
    await pub.waitForTransactionReceipt({ hash: (s.result as { hash: `0x${string}` }).hash });
    expect(await pub.getBalance({ address: STRANGER })).toBe(2000n);
  });

  it("rejected requests stay unsigned", async () => {
    const r = await call("send_transaction", { chainId: 8453, to: STRANGER, value: "5", reason: "again" });
    const rej = spawnSync("node", [CLI, "warden", "reject", r.id as string], { env: env(), encoding: "utf8" });
    expect(rej.status).toBe(0);
    expect((await call("pending_status", { id: r.id })).status).toBe("rejected");
  });

  it("denies other chains and blind hashes", async () => {
    const r = await call("send_transaction", { chainId: 1, to: RECIPIENT, value: "1", reason: "x" });
    expect(r.status).toBe("denied");
    expect(r.isError).toBe(true);
    const h = await call("sign_message", { message: `0x${"ab".repeat(32)}`, reason: "x" });
    expect(h.status).toBe("denied");
  });

  it("signs plain messages and checks unlimited approvals", async () => {
    const m = await call("sign_message", { message: "hello from the agent", reason: "login" });
    expect(m.status).toBe("signed");
    const data = encodeFunctionData({ abi: parseAbi(["function approve(address,uint256)"]), functionName: "approve", args: [STRANGER, 2n ** 256n - 1n] });
    const c = await call("check_transaction", { chainId: 8453, to: RECIPIENT, data });
    expect(c.decision).toBe("ask");
  });

  it("parallel sends can't pass the daily limit", async () => {
    const value = "9000000000000000"; // 0.009 each; about 0.049 of 0.05 is left today
    const all = await Promise.all(Array.from({ length: 8 }, () => call("send_transaction", { chainId: 8453, to: RECIPIENT, value, reason: "parallel" })));
    expect(all.filter((r) => r.status === "sent")).toHaveLength(5);
    expect(all.filter((r) => r.status === "needs_approval")).toHaveLength(3);
  });

  it("approving the same request twice at once sends once", async () => {
    const r = await call("send_transaction", { chainId: 8453, to: STRANGER, value: "7", reason: "twice" });
    const run = () => new Promise<number | null>((ok) => spawn("node", [CLI, "warden", "approve", r.id as string, "--yes"], { env: env() }).on("close", ok));
    const codes = await Promise.all([run(), run()]);
    expect(codes.filter((c) => c === 0)).toHaveLength(1);
  });

  it("rejects bad input", async () => {
    const r = await call("send_transaction", { chainId: 8453, to: "nope", reason: "x" });
    expect(r.isError).toBe(true);
  });
});

describe("vault", () => {
  it("encrypts and refuses a wrong password", async () => {
    const dir = mkdtempSync(join(tmpdir(), "portcullis-vault-"));
    process.env.PORTCULLIS_HOME = dir;
    const { writeVault, unlockVault, vaultAddress } = await import("../src/store");
    const key = generatePrivateKey();
    const addr = writeVault(key, "correct horse");
    expect(addr).toBe(privateKeyToAccount(key).address);
    expect(vaultAddress()).toBe(addr);
    expect(unlockVault("correct horse")).toBe(key);
    expect(() => unlockVault("wrong pass")).toThrow(/Wrong vault password/);
    expect(() => writeVault(key, "correct horse")).toThrow(/already exists/);
    expect(() => writeVault(key, "short")).toThrow();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.PORTCULLIS_HOME;
  });
});
