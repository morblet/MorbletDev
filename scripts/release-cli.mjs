// Copies the standalone CLI into the website and records its size and SHA-256 for the download page.
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "packages/cli/dist-standalone/morblet.mjs");
const bytes = readFileSync(src);
const pkg = JSON.parse(readFileSync(join(root, "packages/cli/package.json"), "utf8"));
copyFileSync(src, join(root, "web/public/morblet.mjs"));
const info = { version: pkg.version, sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
writeFileSync(join(root, "web/lib/cli-release.json"), JSON.stringify(info, null, 2) + "\n");
console.log(`morblet.mjs ${info.version} ${info.bytes} bytes sha256 ${info.sha256}`);
