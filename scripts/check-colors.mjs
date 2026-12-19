// Fails when a hex color appears outside the token files (web/app/globals.css, web/lib/tokens.ts).
// The extension's source is checked too: its theme.css is generated from globals.css at build time.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dirname, "..", "web");
const extension = join(import.meta.dirname, "..", "packages", "extension", "src");
const allowed = new Set(["app/globals.css", "lib/tokens.ts"]);
const hex = /(?<![\w&])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const bad = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (["node_modules", "public"].includes(name) || name.startsWith(".next")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|css|mjs|html)$/.test(name)) {
      const rel = relative(root, p).split("\\").join("/");
      if (allowed.has(rel)) continue;
      readFileSync(p, "utf8").split("\n").forEach((line, i) => {
        for (const m of line.matchAll(hex)) bad.push(`${rel}:${i + 1} ${m[0]}`);
      });
    }
  }
}

walk(root);
walk(extension);
if (bad.length) {
  console.error(`Hex colors outside token files:\n${bad.join("\n")}`);
  process.exit(1);
}
console.log("check:colors ok");
