import { sortFlags, verdictOf, type Severity, type Verdict } from "../types";
import { buildContext, RULES } from "./rules";

export interface SourceFile {
  path: string;
  content: string;
  /** Set when the file is binary; its content is ignored. */
  binary?: boolean;
  size?: number;
}

export interface ScanFinding {
  rule: string;
  severity: Severity;
  title: string;
  detail: string;
  file: string;
  line: number;
  excerpt: string;
}

export interface SkippedFile {
  path: string;
  reason: "too-large" | "ignored" | "binary";
}

export interface ScanReport {
  verdict: Verdict;
  filesScanned: number;
  bytesScanned: number;
  skipped: SkippedFile[];
  findings: ScanFinding[];
  counts: Record<Severity, number>;
  checks: { id: string; title: string }[];
  truncated: boolean;
}

export interface ScanOptions {
  maxFileBytes?: number;
  maxFiles?: number;
  maxFindingsPerRule?: number;
  /** Left out by the caller before scanning: reported as not checked. */
  skippedLarge?: string[];
  unreadDirs?: string[];
  truncated?: boolean;
}

/** Installed dependencies and tool state. Shipped output (dist, build, vendor…) is scanned: it is what runs. */
const IGNORED_DIRS = /(^|\/)(node_modules|\.git|\.venv|venv|__pycache__)\//;
const IGNORED_FILES = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|go\.sum|composer\.lock)$/;
const BINARY_EXT = /\.(exe|dll|so|dylib|node|bin|scr|msi|dmg|app|jar|class|wasm|pyc|o|a)$/i;
const MEDIA_EXT = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|mp[34]|mov|webm|wav|ogg|flac|woff2?|ttf|otf|eot|pdf|zip|gz|tgz|7z|rar)$/i;

/** Rules whose hits stay at full severity even inside test folders. */
const MALWARE_RULES = new Set(["exfil-endpoint", "wallet-store-access", "reverse-shell", "obfuscated-exec", "clipboard-hijack", "ask-for-secret", "send-to-address"]);

/** Largest file read by every caller (web, API, CLI). Bigger ones are reported as not checked. */
export const MAX_FILE_BYTES = 5_000_000;

export const SCAN_CHECKS = RULES.map((r) => ({ id: r.id, title: r.title }));

export function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

/** Decides whether a path should be scanned at all. */
export function shouldScan(path: string): SkippedFile["reason"] | null {
  const p = normalizePath(path);
  if (IGNORED_DIRS.test(p) || IGNORED_FILES.test(p) || MEDIA_EXT.test(p)) return "ignored";
  if (BINARY_EXT.test(p)) return "binary";
  return null;
}

/** The dependency folder a skipped path sits in, if any. */
export function unreadDir(path: string): string | null {
  const m = /^((?:.*?\/)?(?:node_modules|\.venv|venv|__pycache__))\//.exec(normalizePath(path));
  return m ? `${m[1]}/` : null;
}

export function looksBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 8000);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
  return false;
}

export function scanFiles(files: SourceFile[], opts: ScanOptions = {}): ScanReport {
  const maxFileBytes = opts.maxFileBytes ?? MAX_FILE_BYTES;
  const maxFiles = opts.maxFiles ?? 5_000;
  const perRule = opts.maxFindingsPerRule ?? 25;

  const findings: ScanFinding[] = [];
  const skipped: SkippedFile[] = [];
  const perRuleCount = new Map<string, number>();
  let filesScanned = 0;
  let bytesScanned = 0;
  let truncated = false;
  let incomplete = opts.truncated ?? false;
  const large = [...(opts.skippedLarge ?? [])];
  const unreadDirs = new Set(opts.unreadDirs ?? []);
  for (const path of large) skipped.push({ path, reason: "too-large" });

  for (const file of files) {
    const path = normalizePath(file.path);
    const reason = shouldScan(path);
    if (reason === "ignored") {
      skipped.push({ path, reason });
      const dir = unreadDir(path);
      if (dir) unreadDirs.add(dir);
      continue;
    }
    if (reason === "binary" || file.binary) {
      // Shipping executables inside a skill or repo is worth knowing about.
      skipped.push({ path, reason: "binary" });
      findings.push({
        rule: "native-binary",
        severity: "warning",
        title: "Ships a compiled binary",
        detail: "Compiled files can't be read or checked. Prefer source you can review.",
        file: path,
        line: 0,
        excerpt: path,
      });
      continue;
    }
    const size = file.size ?? file.content.length;
    if (size > maxFileBytes) {
      skipped.push({ path, reason: "too-large" });
      large.push(path);
      continue;
    }
    if (filesScanned >= maxFiles) {
      incomplete = true;
      break;
    }
    filesScanned++;
    bytesScanned += size;

    const text = file.content;
    const lines = text.split(/\r?\n/);
    const ctx = buildContext(path, text);
    for (const rule of RULES) {
      if (!rule.kinds.includes(ctx.kind)) continue;
      for (const hit of rule.run(lines, ctx, text)) {
        let severity = hit.severity ?? rule.severity;
        // Tests and fixtures don't run on install: one level lower, except clear malware patterns.
        if (ctx.isTest && !MALWARE_RULES.has(rule.id)) {
          if (severity === "warning") severity = "info";
          else if (severity === "danger") severity = "warning";
        }
        // Capped per severity, so a flood of minor hits can't push out a danger.
        const key = `${rule.id}:${severity}`;
        const n = perRuleCount.get(key) ?? 0;
        if (n >= perRule) {
          truncated = true;
          continue;
        }
        perRuleCount.set(key, n + 1);
        findings.push({
          rule: rule.id,
          severity,
          title: rule.title,
          detail: hit.detail ?? rule.detail,
          file: path,
          line: hit.line,
          excerpt: hit.excerpt,
        });
      }
    }
  }

  // Anything not read is said out loud, so the verdict is never "clear" over code nobody checked.
  const unread = (title: string, detail: string, file: string) => findings.push({ rule: "unread-code", severity: "warning", title, detail, file, line: 0, excerpt: file });
  for (const path of large.slice(0, perRule)) unread("File too large to check", "This file was not read. Large files are a common place to hide code.", path);
  for (const dir of [...unreadDirs].slice(0, perRule)) unread("Dependency folder not checked", "Code in this folder was not read. Delete it and install dependencies yourself from the lockfile.", dir);
  if (incomplete) unread("Not everything was checked", "The scan stopped at its size limit. Scan one folder at a time to cover the rest.", "(scan limit)");

  const sorted = sortFlags(findings);
  const counts: Record<Severity, number> = { danger: 0, warning: 0, info: 0 };
  for (const f of sorted) counts[f.severity]++;

  return {
    verdict: verdictOf(sorted),
    filesScanned,
    bytesScanned,
    skipped,
    findings: sorted,
    counts,
    checks: [...SCAN_CHECKS, { id: "native-binary", title: "Ships a compiled binary" }, { id: "unread-code", title: "Code that could not be checked" }],
    truncated: truncated || incomplete,
  };
}
