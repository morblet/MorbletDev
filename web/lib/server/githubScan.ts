import "server-only";
import { gunzipSync } from "node:zlib";
import { MAX_FILE_BYTES, parseGithubUrl, readTar, scanFiles } from "@morblet/core";
import { BadRequest } from "./http";

const MAX_GZ = 40_000_000;

async function readCapped(res: Response, cap: number): Promise<Uint8Array> {
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > cap) {
      await reader.cancel();
      throw new BadRequest("Too large for a scan on the site. Link a single folder (…/tree/<branch>/<folder>) or use the CLI.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** Downloads a public GitHub repository (or one folder of it) and runs the skill/repo scanner on it. */
export async function scanGithub(url: string) {
  const t = parseGithubUrl(url);
  if (!t) throw new BadRequest("Paste a public GitHub link like github.com/owner/repo.");
  const res = await fetch(`https://codeload.github.com/${t.owner}/${t.repo}/tar.gz/${encodeURI(t.ref)}`, { signal: AbortSignal.timeout(45_000), cache: "no-store" });
  if (res.status === 404) throw new BadRequest("Repository not found. It may be private or the branch may not exist.");
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const gz = await readCapped(res, MAX_GZ);
  const tar = gunzipSync(gz, { maxOutputLength: 200_000_000 });
  const files = readTar(new Uint8Array(tar.buffer, tar.byteOffset, tar.byteLength), { maxFiles: 4000, maxTotalBytes: 40_000_000, maxFileBytes: MAX_FILE_BYTES, subPath: t.subPath });
  if (!files.files.length && !files.skippedLarge.length && !files.unreadDirs.length) throw new BadRequest(t.subPath ? "No files found in that folder." : "No files found in this repository.");
  const report = scanFiles(files.files, { skippedLarge: files.skippedLarge, unreadDirs: files.unreadDirs, truncated: files.truncated });
  return {
    target: `github.com/${t.owner}/${t.repo}${t.ref !== "HEAD" ? `@${t.ref}` : ""}${t.subPath ? `/${t.subPath}` : ""}`,
    ...report,
    skipped: report.skipped.slice(0, 200),
    skippedCount: report.skipped.length,
  };
}
