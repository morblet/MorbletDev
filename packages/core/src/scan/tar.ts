import { looksBinary, normalizePath, shouldScan, unreadDir, type SourceFile } from "./scanner";

export interface TarLimits {
  maxFiles: number;
  maxTotalBytes: number;
  maxFileBytes: number;
  /** Only keep entries under this sub-path (after the archive's top folder). */
  subPath?: string;
}

export interface TarResult {
  files: SourceFile[];
  skippedLarge: string[];
  /** Dependency folders left out. */
  unreadDirs: string[];
  truncated: boolean;
}

function readString(buf: Uint8Array, start: number, len: number): string {
  let end = start;
  while (end < start + len && buf[end] !== 0) end++;
  return new TextDecoder().decode(buf.subarray(start, end));
}

function readOctal(buf: Uint8Array, start: number, len: number): number {
  const s = readString(buf, start, len).trim();
  return s ? parseInt(s, 8) : 0;
}

/**
 * Reads an uncompressed (already gunzipped) ustar archive, as served by
 * GitHub's codeload. Strips the top-level folder GitHub adds.
 */
export function readTar(data: Uint8Array, limits: TarLimits): TarResult {
  const files: SourceFile[] = [];
  const skippedLarge: string[] = [];
  const unread = new Set<string>();
  let total = 0;
  let truncated = false;
  let offset = 0;
  let longName: string | null = null;
  let paxPath: string | null = null;
  const sub = limits.subPath ? normalizePath(limits.subPath).replace(/\/?$/, "/") : "";
  const decoder = new TextDecoder("utf-8", { fatal: false });

  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = readString(header, 0, 100);
    const size = readOctal(header, 124, 12);
    const type = String.fromCharCode(header[156] ?? 48);
    const prefix = readString(header, 345, 155);
    const bodyStart = offset + 512;
    const body = data.subarray(bodyStart, bodyStart + size);
    offset = bodyStart + Math.ceil(size / 512) * 512;

    if (type === "L") {
      longName = readString(body, 0, body.length);
      continue;
    }
    if (type === "x") {
      const m = /\d+ path=([^\n]*)\n/.exec(decoder.decode(body));
      paxPath = m?.[1] ?? null;
      continue;
    }
    if (type === "g") continue;

    let fullPath = paxPath ?? longName ?? (prefix ? `${prefix}/${name}` : name);
    longName = null;
    paxPath = null;
    if (type !== "0" && type !== "\0" && type !== "7") continue; // regular files only

    fullPath = normalizePath(fullPath);
    const slash = fullPath.indexOf("/");
    const rel = slash >= 0 ? fullPath.slice(slash + 1) : fullPath;
    if (!rel) continue;
    if (sub && !rel.startsWith(sub)) continue;
    if (shouldScan(rel) === "ignored") {
      const dir = unreadDir(rel);
      if (dir) unread.add(dir);
      continue;
    }

    if (files.length >= limits.maxFiles) {
      truncated = true;
      break;
    }
    if (size > limits.maxFileBytes) {
      skippedLarge.push(rel);
      continue;
    }
    if (total + size > limits.maxTotalBytes) {
      truncated = true;
      break;
    }
    total += size;
    const binary = looksBinary(body);
    files.push({ path: rel, content: binary ? "" : decoder.decode(body), binary, size });
  }
  return { files, skippedLarge, unreadDirs: [...unread], truncated };
}

export interface GithubTarget {
  owner: string;
  repo: string;
  ref: string;
  subPath?: string;
}

/** Parses github.com/owner/repo[/tree/ref/sub/path] URLs. */
export function parseGithubUrl(input: string): GithubTarget | null {
  let url: URL;
  try {
    url = new URL(input.trim().startsWith("http") ? input.trim() : `https://${input.trim()}`);
  } catch {
    return null;
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0]!;
  const repo = parts[1]!.replace(/\.git$/, "");
  const valid = /^[A-Za-z0-9_.-]+$/;
  if (!valid.test(owner) || !valid.test(repo)) return null;
  if ((parts[2] === "tree" || parts[2] === "blob") && parts[3]) {
    const ref = parts[3];
    if (!/^[A-Za-z0-9_.\/-]+$/.test(ref)) return null;
    const subPath = parts.slice(4).join("/") || undefined;
    return { owner, repo, ref, subPath };
  }
  return { owner, repo, ref: "HEAD" };
}
