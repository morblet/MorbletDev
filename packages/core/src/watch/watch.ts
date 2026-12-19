import type { ScanReport } from "../scan/scanner";

/**
 * Skill Watch: the public list of popular MCP servers and agent skills, re-scanned with Skill Scan.
 * This module turns a scan into a status, compares it with the last one, and draws the badge.
 */

export interface WatchEntry {
  /** Lowercase slug used in /watch and /badge/<id>.svg. */
  id: string;
  name: string;
  kind: "mcp" | "skill";
  /** github.com/owner/repo[/tree/ref/path] */
  url: string;
}

export interface WatchSnapshot {
  at: string;
  verdict: "clear" | "review" | "danger";
  danger: number;
  warning: number;
  info: number;
  files: number;
  /** Rule ids that fired, for comparing runs. */
  rules: string[];
}

export type WatchState = "clear" | "review" | "danger" | "worse" | "error";

export interface WatchStatus {
  state: WatchState;
  text: string;
  current: WatchSnapshot | null;
  previous: WatchSnapshot | null;
  /** Rules that fired now but not last time. */
  newRules: string[];
}

export const WATCH_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function snapshotOf(report: Pick<ScanReport, "verdict" | "findings" | "filesScanned">, at: Date): WatchSnapshot {
  const count = (s: string) => report.findings.filter((f) => f.severity === s).length;
  return {
    at: at.toISOString(),
    verdict: report.verdict,
    danger: count("danger"),
    warning: count("warning"),
    info: count("info"),
    files: report.filesScanned,
    rules: [...new Set(report.findings.map((f) => f.rule))].sort(),
  };
}

const RANK = { clear: 0, review: 1, danger: 2 } as const;

/** The current result got worse than the previous one: a worse verdict, more dangers, or a new danger rule. */
export function isWorse(prev: WatchSnapshot, cur: WatchSnapshot): boolean {
  if (RANK[cur.verdict] > RANK[prev.verdict]) return true;
  if (cur.danger > prev.danger) return true;
  if (cur.verdict !== "clear" && cur.warning > prev.warning && cur.verdict === prev.verdict && cur.danger >= prev.danger && cur.rules.some((r) => !prev.rules.includes(r))) return true;
  return false;
}

export function watchStatus(current: WatchSnapshot | null, previous: WatchSnapshot | null, error?: string): WatchStatus {
  if (!current) return { state: "error", text: error ? `Scan failed: ${error}` : "Not scanned yet", current: null, previous, newRules: [] };
  const newRules = previous ? current.rules.filter((r) => !previous.rules.includes(r)) : [];
  if (previous && isWorse(previous, current)) {
    return { state: "worse", text: `Worse since ${previous.at.slice(0, 10)}`, current, previous, newRules };
  }
  const text = current.verdict === "clear" ? "Nothing unusual found" : current.verdict === "review" ? `${current.warning} to review` : `${current.danger} danger finding${current.danger === 1 ? "" : "s"}`;
  return { state: current.verdict, text, current, previous, newRules };
}

export interface BadgeColors {
  labelBg: string;
  labelText: string;
  clear: string;
  review: string;
  danger: string;
  muted: string;
  ink: string;
}

export const BADGE_TEXT: Record<WatchState, string> = {
  clear: "no findings",
  review: "review",
  danger: "danger",
  worse: "worse",
  error: "not scanned",
};

/** Rough width of a string in 11 px Verdana, the usual badge font. */
function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += /[ijlt.,:;'|!]/.test(ch) ? 3.6 : /[mwMW]/.test(ch) ? 10 : /[A-Z0-9]/.test(ch) ? 7.6 : 6.6;
  return Math.ceil(w);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The "Scanned by Morblet" badge as an SVG string. Colors come from the caller (the site's tokens). */
export function badgeSvg(state: WatchState, colors: BadgeColors, label = "scanned by Morblet"): string {
  const message = BADGE_TEXT[state];
  const fill = state === "clear" ? colors.clear : state === "review" ? colors.review : state === "danger" || state === "worse" ? colors.danger : colors.muted;
  const lw = textWidth(label) + 14;
  const mw = textWidth(message) + 14;
  const w = lw + mw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${esc(`${label}: ${message}`)}"><title>${esc(`${label}: ${message}`)}</title><clipPath id="r"><rect width="${w}" height="20" rx="2"/></clipPath><g clip-path="url(#r)"><rect width="${lw}" height="20" fill="${colors.labelBg}"/><rect x="${lw}" width="${mw}" height="20" fill="${fill}"/></g><g font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle"><text x="${lw / 2}" y="14" fill="${colors.labelText}">${esc(label)}</text><text x="${lw + mw / 2}" y="14" fill="${colors.ink}">${esc(message)}</text></g></svg>`;
}
