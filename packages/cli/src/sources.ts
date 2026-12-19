import { readdirSync, readFileSync, statSync, lstatSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { MAX_FILE_BYTES, looksBinary, parseGithubUrl, readTar, shouldScan, unreadDir, type SourceFile } from "@morblet/core";

export const LIMITS = { maxFiles: 5000, maxTotalBytes: 50_000_000, maxFileBytes: MAX_FILE_BYTES };

export interface Loaded {
  files: SourceFile[];
  label: string;
  truncated: boolean;
  unreadDirs: string[];
  skippedLarge: string[];
}

/** Walks a folder without following symlinks. */
export function loadLocal(root: string): Loaded {
  const files: SourceFile[] = [];
  const skippedLarge: string[] = [];
  let total = 0;
  let truncated = false;
  const unread = new Set<string>();
  const st = statSync(root);
  if (st.isFile()) {
    const buf = readFileSync(root);
    const name = root.split(/[\\/]/).pop() ?? root;
    return { files: [{ path: name, content: looksBinary(buf) ? "" : buf.toString("utf8"), binary: looksBinary(buf), size: buf.length }], label: root, truncated: false, skippedLarge, unreadDirs: [] };
  }
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      const full = join(dir, name);
      const rel = relative(root, full).split(sep).join("/");
      let ls;
      try {
        ls = lstatSync(full);
      } catch {
        continue;
      }
      if (ls.isSymbolicLink()) continue;
      if (ls.isDirectory()) {
        if (shouldScan(`${rel}/x`) === "ignored") {
          const d = unreadDir(`${rel}/x`);
          if (d) unread.add(d);
          continue;
        }
        stack.push(full);
        continue;
      }
      if (!ls.isFile()) continue;
      if (shouldScan(rel) === "ignored") continue;
      if (files.length >= LIMITS.maxFiles || total + ls.size > LIMITS.maxTotalBytes) {
        truncated = true;
        break;
      }
      if (ls.size > LIMITS.maxFileBytes) {
        skippedLarge.push(rel);
        continue;
      }
      const buf = readFileSync(full);
      total += buf.length;
      const binary = looksBinary(buf);
      files.push({ path: rel, content: binary ? "" : buf.toString("utf8"), binary, size: buf.length });
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, label: root, truncated, skippedLarge, unreadDirs: [...unread] };
}

/** Downloads with up to 3 attempts; big archives sometimes drop mid-transfer. */
async function download(url: string): Promise<Uint8Array> {
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
      if (res.status === 404) throw Object.assign(new Error("Repository not found, or it is private."), { final: true });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      last = e;
      if ((e as { final?: boolean }).final) throw e;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw new Error(`Download from GitHub failed after 3 tries: ${(last as Error)?.message ?? last}`);
}

export async function loadGithub(url: string): Promise<Loaded> {
  const t = parseGithubUrl(url);
  if (!t) throw new Error("Not a GitHub repository link.");
  const tarUrl = `https://codeload.github.com/${t.owner}/${t.repo}/tar.gz/${encodeURI(t.ref)}`;
  const gz = await download(tarUrl);
  if (gz.length > 100_000_000) throw new Error("Repository archive is larger than 100 MB. Scan one folder instead: github.com/<owner>/<repo>/tree/<branch>/<folder>");
  const tar = gunzipSync(gz, { maxOutputLength: 300_000_000 });
  const r = readTar(new Uint8Array(tar.buffer, tar.byteOffset, tar.byteLength), { ...LIMITS, subPath: t.subPath });
  return { files: r.files, label: `github.com/${t.owner}/${t.repo}${t.ref !== "HEAD" ? `@${t.ref}` : ""}${t.subPath ? `/${t.subPath}` : ""}`, truncated: r.truncated, skippedLarge: r.skippedLarge, unreadDirs: r.unreadDirs };
}
