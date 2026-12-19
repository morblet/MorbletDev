import type { Metadata } from "next";
import { pageMetadata } from "@/lib/pages";
import { Bot, Check, Hand, X } from "lucide-react";
import { DEFAULT_POLICY } from "@morblet/core";
import { PageHeader } from "@/components/ui";
import { CliInstall } from "@/components/CliInstall";
import { cli } from "@/lib/config";
import cliRelease from "@/lib/cli-release.json";

export const metadata: Metadata = pageMetadata("warden");

const DECISIONS = [
  { icon: Check, tone: "text-clear", title: "Goes through", line: "Within budget, to a contract or recipient on your list, after a dry run." },
  { icon: Hand, tone: "text-warning", title: "Waits for you", line: "Approvals, permits, unfamiliar contracts and anything over budget pause until you approve in the terminal." },
  { icon: X, tone: "text-danger", title: "Turned down", line: "Chains outside the policy, EIP-7702 delegations, raw hash signatures and whatever the policy forbids." },
];

const TOOLS = [
  ["wallet_info", "The address, allowed chains and budget"],
  ["check_transaction", "Describes a transaction and predicts the Warden verdict without signing."],
  ["send_transaction", "Sends, parks or rejects by policy; the agent must give a reason."],
  ["sign_message", "Readable text like sign-in messages; raw hashes get rejected."],
  ["sign_typed_data", "Permits and orders, once you say yes."],
  ["pending_status", "Tells the agent how you ruled on a parked request."],
];

const POLICY_NOTES: [string, string][] = [
  ["chains", "Chain ids open to the agent; Base and Robinhood Chain to start."],
  ["maxNativePerTx", "ETH ceiling for one transaction, in wei; 0.01 ETH to start."],
  ["maxNativePerDay", "ETH ceiling per UTC day; 0.05 ETH to start."],
  ["allowContracts", "Contracts it can call freely, a single router for example."],
  ["allowRecipients", "Addresses it can pay without checking in."],
  ["approvals", "ask or deny, covering approve, permit and setApprovalForAll."],
  ["unknownContracts", "ask or deny, for anything missing from allowContracts."],
  ["typedSignatures", "ask or deny, for EIP-712 messages."],
];

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-[var(--radius-ctl)] border border-line bg-raised px-4 py-3 font-mono text-[13px] leading-6 text-muted">{children}</pre>;
}

export default function WardenPage() {
  const command = cli.published ? "npx" : "node";
  const args = cli.published ? ["-y", `${cli.npmPackage}@${cliRelease.version}`, "warden", "mcp"] : ["/full/path/to/morblet.mjs", "warden", "mcp"];
  const mcpJson = JSON.stringify({ mcpServers: { "morblet-warden": { command, args, env: { MORBLET_VAULT_PASSWORD: "your vault password" } } } }, null, 2);
  const claudeCmd = `claude mcp add morblet-warden -e MORBLET_VAULT_PASSWORD=… -- ${command} ${args.join(" ")}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <PageHeader eyebrowIcon={<Bot className="size-7 text-accent" aria-hidden />} title="Warden" lead="Hand Claude Code, Codex, Cursor or any other MCP agent a wallet with a ceiling. The agent gets a set of tools; the key stays encrypted on your computer." />

      <ul className="grid gap-4 sm:grid-cols-3">
        {DECISIONS.map((d) => (
          <li key={d.title} className="rounded-[var(--radius-card)] border border-line bg-raised p-5">
            <d.icon className={`size-5 ${d.tone}`} aria-hidden />
            <p className="mt-3 font-semibold text-text">{d.title}</p>
            <p className="mt-1 text-sm text-muted">{d.line}</p>
          </li>
        ))}
      </ul>

      <div className="mt-14 grid gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <ol className="min-w-0 space-y-10">
          <li>
            <h2 className="text-lg font-semibold">1. Install the command line</h2>
            <div className="mt-3">
              <CliInstall example="warden init" note="Makes a fresh wallet, locks it with your password and drops a starter policy in ~/.morblet. Add --import to reuse a key you already have." />
            </div>
          </li>
          <li>
            <h2 className="text-lg font-semibold">2. Top it up, lightly</h2>
            <p className="mt-2 text-sm text-muted">
              Run <span className="font-mono text-text">{cli.run} warden info</span> for the address, then send just enough for the job. Think of it as pocket money.
            </p>
          </li>
          <li>
            <h2 className="text-lg font-semibold">3. Plug in the agent</h2>
            <p className="mt-2 text-sm text-muted">Claude Code:</p>
            <div className="mt-2">
              <Code>{claudeCmd}</Code>
            </div>
            <p className="mt-4 text-sm text-muted">Cursor, Codex, Windsurf or another MCP client:</p>
            <div className="mt-2">
              <Code>{mcpJson}</Code>
            </div>
          </li>
          <li>
            <h2 className="text-lg font-semibold">4. Rule on parked requests</h2>
            <p className="mt-2 text-sm text-muted">Your agent gives you a request id. Look at it from your own terminal:</p>
            <div className="mt-2">
              <Code>{`${cli.run} warden pending\n${cli.run} warden approve 3f9a1c07\n${cli.run} warden reject 3f9a1c07`}</Code>
            </div>
            <p className="mt-2 text-sm text-faint">Approval runs the policy a second time, so nothing it rejects can be forced through. A parked request lapses after an hour, and every event lands in ~/.morblet/log.jsonl.</p>
          </li>
        </ol>

        <aside className="min-w-0 space-y-8">
          <section>
            <h2 className="text-lg font-semibold">What the agent can call</h2>
            <dl className="mt-3 divide-y divide-line rounded-[var(--radius-card)] border border-line">
              {TOOLS.map(([name, line]) => (
                <div key={name} className="px-4 py-2.5">
                  <dt className="font-mono text-[13px] text-text">{name}</dt>
                  <dd className="text-sm text-muted">{line}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section>
            <h2 className="text-lg font-semibold">Budget file</h2>
            <p className="mt-2 text-sm text-muted">
              Edit <span className="font-mono text-text">~/.morblet/policy.json</span>. As shipped:
            </p>
            <div className="mt-3">
              <Code>{JSON.stringify(DEFAULT_POLICY, null, 2)}</Code>
            </div>
            <dl className="mt-3 space-y-1.5 text-sm">
              {POLICY_NOTES.map(([k, v]) => (
                <div key={k}>
                  <dt className="inline font-mono text-[13px] text-text">{k}</dt> <dd className="inline text-muted">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="rounded-[var(--radius-card)] border border-line p-4 text-sm text-muted">
            <p className="font-semibold text-text">Fence off ~/.morblet</p>
            <p className="mt-1">The key never enters the agent&apos;s tools or context. An agent with an unrestricted shell can still open files in your home folder, though, so run it in a sandbox or a shell limited to one folder.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
