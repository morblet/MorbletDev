/**
 * Review window. Shows what the site asked the wallet to do, checks the site, simulates
 * transactions, and sends the user's choice back to the tab. Text from the page is only ever
 * set with textContent, never parsed as HTML.
 */
import {
  analyzeWalletRequest,
  chainById,
  explainSimulation,
  sortFlags,
  unknownSelectors,
  verdictOf,
  type Flag,
  type LinkReport,
  type RequestAnalysis,
  type SimExplanation,
  type SimResult,
  type TokenInfo,
  type Verdict,
} from "@morblet/core";
import { reqKey, type PendingReview, type RuntimeMessage } from "./messages";

declare const __API__: string;
const API = __API__;

type Child = Node | string | null | undefined | false;
function h(tag: string, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(typeof c === "string" ? document.createTextNode(c) : c);
  return el;
}

const $ = (id: string) => document.getElementById(id)!;

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, cache: "no-store" });
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? `Request failed (${res.status})`);
  return body;
}

const VERDICT_TEXT: Record<Verdict, string> = { danger: "Danger", review: "Review before you continue", clear: "Nothing unusual found" };

let decided = false;
let pending: PendingReview | null = null;

async function decide(allow: boolean) {
  if (decided || !pending) return;
  decided = true;
  const p = pending;
  await chrome.storage.session.remove(reqKey(p.id));
  await chrome.tabs.sendMessage(p.tabId, { type: "decision", id: p.id, allow } satisfies RuntimeMessage, { frameId: p.frameId }).catch(() => undefined);
  window.close();
}

function flagList(flags: Flag[]): HTMLElement | null {
  if (!flags.length) return null;
  return h(
    "ul",
    { class: "flags" },
    ...sortFlags(flags).map((f) => h("li", { class: `flag ${f.severity}` }, h("span", { class: "tag" }, f.severity === "danger" ? "Danger" : f.severity === "warning" ? "Review" : "Info"), h("div", {}, h("p", { class: "flag-title" }, f.title), h("p", { class: "muted" }, f.detail)))),
  );
}

function hostOf(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

interface State {
  analysis: RequestAnalysis;
  link: { status: "loading" } | { status: "error"; message: string } | { status: "done"; report: LinkReport & { listChecked?: boolean } };
  sim: { status: "none"; reason?: string } | { status: "loading" } | { status: "error"; message: string } | { status: "done"; result: SimExplanation };
}

let state: State;

function allFlags(s: State): Flag[] {
  const flags = [...s.analysis.flags];
  // A check that did not finish is a reason to review, never an all clear.
  const unchecked = (id: string, title: string, detail: string) => flags.push({ id, severity: "warning", title, detail });
  if (s.link.status === "done") flags.push(...s.link.report.flags);
  if (s.link.status === "error") unchecked("link-unchecked", "The site could not be checked", `${s.link.message}. Make sure you are on the right site.`);
  if (s.link.status === "done" && !s.link.report.listChecked) unchecked("list-unchecked", "Phishing list not available", "The site's name was checked, but not against the phishing list. Make sure you are on the right site.");
  if (s.sim.status === "error") unchecked("sim-unchecked", "Could not be simulated", `${s.sim.message}. What leaves your wallet is unknown.`);
  if (s.sim.status === "none" && s.sim.reason) unchecked("sim-skipped", "Not simulated", s.sim.reason);
  if (s.sim.status === "done") {
    const have = new Set(flags.map((f) => f.id));
    const same: Record<string, string> = { "sim-unlimited-approval": "unlimited-approval", "sim-approval-all": "approval-for-all" };
    flags.push(...s.sim.result.flags.filter((f) => !same[f.id] || !have.has(same[f.id]!)));
  }
  return flags;
}

function render() {
  const s = state;
  const p = pending!;
  const flags = allFlags(s);
  const verdict = verdictOf(flags);
  const checking = s.link.status === "loading" || s.sim.status === "loading";
  const chain = s.analysis.chainId ? chainById(s.analysis.chainId) : undefined;

  const site = h(
    "section",
    { class: "card site" },
    h("p", { class: "label" }, "Site"),
    h("p", { class: "host" }, hostOf(p.origin)),
    s.link.status === "loading"
      ? h("p", { class: "muted" }, "Checking the site against phishing lists…")
      : s.link.status === "error"
        ? h("p", { class: "warn-text" }, `Couldn't check the site: ${s.link.message}`)
        : h("p", { class: s.link.report.verdict === "clear" ? "muted" : "warn-text" }, s.link.report.verdict === "clear" ? (s.link.report.official ? `Official domain of ${s.link.report.official}.` : !s.link.report.listChecked ? "The phishing list could not be loaded." : "Not on the phishing lists Morblet checks.") : "This site raised a warning. See below."),
  );

  const banner = h(
    "section",
    { class: `banner ${checking ? "checking" : verdict}`, role: "status" },
    h("p", { class: "banner-title" }, checking ? "Checking…" : VERDICT_TEXT[verdict]),
    h("p", { class: "muted" }, `${s.analysis.title}${chain ? ` on ${chain.name}` : s.analysis.chainId ? ` on chain ${s.analysis.chainId}` : ""}`),
  );

  let simEl: HTMLElement | null = null;
  if (s.sim.status === "loading") simEl = h("section", { class: "card" }, h("p", { class: "label" }, "What changes in your wallet"), h("p", { class: "muted" }, "Running it against the live chain…"));
  else if (s.sim.status === "error") simEl = h("section", { class: "card" }, h("p", { class: "label" }, "What changes in your wallet"), h("p", { class: "warn-text" }, `Couldn't simulate it: ${s.sim.message}`));
  else if (s.sim.status === "none" && s.sim.reason) simEl = h("section", { class: "card" }, h("p", { class: "label" }, "What changes in your wallet"), h("p", { class: "muted" }, s.sim.reason));
  else if (s.sim.status === "done") {
    simEl = h(
      "section",
      { class: "card" },
      h("p", { class: "label" }, "What changes in your wallet"),
      h("ul", { class: "changes" }, ...s.sim.result.lines.map((l) => h("li", { class: l.direction }, h("span", { class: "dot" }, l.direction === "out" ? "−" : l.direction === "in" ? "+" : "!"), l.text))),
      h("p", { class: "faint" }, "Simulated on the chain as it is now. A contract can behave differently when the transaction is mined."),
    );
  }

  const explained = s.analysis.explanations.map((e, i) =>
    h(
      "section",
      { class: "card" },
      h("p", { class: "label" }, s.analysis.explanations.length > 1 ? `Call ${i + 1}` : "What you're asked to sign"),
      h("p", { class: "strong" }, e.title),
      h("p", { class: "muted" }, e.summary),
      e.points.length ? h("ul", { class: "points" }, ...e.points.map((pt) => h("li", {}, pt))) : null,
      e.call?.signature || e.call?.functionName ? h("p", { class: "mono faint" }, `${e.call.signature ?? e.call.functionName}${e.call.toLabel ? ` on ${e.call.toLabel}` : ""}`) : null,
      e.kind === "message" ? h("pre", { class: "message" }, e.fields.find((f) => f.label === "message")?.value ?? "") : null,
    ),
  );

  const raw = h("details", { class: "card" }, h("summary", {}, "Raw request"), h("pre", { class: "mono raw" }, `${p.method}\n${JSON.stringify(p.params, null, 2)}`));

  $("content").replaceChildren(banner, site, ...[flagList(flags)].filter(Boolean) as HTMLElement[], ...(simEl ? [simEl] : []), ...explained, raw);

  const cont = $("continue") as HTMLButtonElement;
  const reject = $("reject") as HTMLButtonElement;
  cont.className = verdict === "danger" ? "btn ghost" : "btn primary";
  reject.className = verdict === "danger" ? "btn danger" : "btn ghost";
  cont.textContent = verdict === "danger" ? "Continue anyway" : "Continue to wallet";
}

async function loadSignatures(a: RequestAnalysis): Promise<RequestAnalysis> {
  const selectors = [...new Set(a.explanations.flatMap((e) => (e.call ? [...unknownSelectors(e.call)] : [])))].slice(0, 20);
  if (!selectors.length) return a;
  try {
    const { signatures } = await getJson<{ signatures: Record<string, string[]> }>(`/api/signatures?s=${selectors.join(",")}`);
    return analyzeWalletRequest(pending!.method, pending!.params, { walletChainId: pending!.chainId, origin: pending!.origin, signatures });
  } catch {
    return a;
  }
}

async function main() {
  const id = new URLSearchParams(location.search).get("id") ?? "";
  const { [reqKey(id)]: stored } = await chrome.storage.session.get(reqKey(id));
  if (!stored) {
    $("content").replaceChildren(h("section", { class: "card" }, h("p", { class: "strong" }, "This request is no longer waiting."), h("p", { class: "muted" }, "It was answered or the tab was closed. You can close this window.")));
    $("actions").hidden = true;
    return;
  }
  pending = stored as PendingReview;
  $("continue").addEventListener("click", () => void decide(true));
  $("reject").addEventListener("click", () => void decide(false));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") void decide(false);
  });

  const analysis = analyzeWalletRequest(pending.method, pending.params, { walletChainId: pending.chainId, origin: pending.origin });
  const chainOk = !!(analysis.chainId && chainById(analysis.chainId));
  state = {
    analysis,
    link: { status: "loading" },
    sim: analysis.simulate
      ? chainOk
        ? { status: "loading" }
        : { status: "none", reason: analysis.chainId ? `Morblet can't simulate on chain ${analysis.chainId} yet. The decoded request still applies.` : "The wallet didn't say which chain this is for, so it wasn't simulated." }
      : { status: "none", reason: analysis.simulateSkipped ?? (analysis.kind === "transaction" || analysis.kind === "batch" ? "The request doesn't name the sending wallet, so it wasn't simulated." : undefined) },
  };
  render();
  ($("reject") as HTMLButtonElement).focus();

  const tasks: Promise<void>[] = [];
  tasks.push(
    getJson<LinkReport & { listChecked?: boolean }>(`/api/link?url=${encodeURIComponent(pending.origin)}`).then(
      (report) => void (state.link = { status: "done", report }),
      (e: Error) => void (state.link = { status: "error", message: e.message }),
    ),
  );
  tasks.push(loadSignatures(analysis).then((a) => void (state.analysis = a)));
  if (analysis.simulate && chainOk) {
    tasks.push(
      getJson<{ sim: SimResult; tokens: Record<string, TokenInfo>; nativeSymbol: string; chainId: number }>("/api/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chainId: analysis.chainId, from: analysis.simulate.from, calls: analysis.simulate.calls }),
      }).then(
        (r) => void (state.sim = { status: "done", result: explainSimulation(r.sim, { tokens: r.tokens, nativeSymbol: r.nativeSymbol, chainId: r.chainId }) }),
        (e: Error) => void (state.sim = { status: "error", message: e.message }),
      ),
    );
  }
  for (const t of tasks) void t.then(render);
}

void main();
