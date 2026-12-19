// Records the first scan of every Skill Watch entry that has none yet, using the same scanner as the
// site (the single-file CLI build). Usage: node scripts/skill-watch-baseline.mjs [--all]
// Writes web/lib/skill-watch.json. Network: downloads each public repository from GitHub.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const file = join(root, "web", "lib", "skill-watch.json");
const cli = join(root, "web", "public", "morblet.mjs");
const all = process.argv.includes("--all");
const cfg = JSON.parse(readFileSync(file, "utf8"));

for (const e of cfg.entries) {
  if (!all && cfg.baseline[e.id]) continue;
  process.stdout.write(`${e.id} ... `);
  try {
    const out = execFileSync(process.execPath, [cli, "scan", e.url, "--json", "--fail-on", "never"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: 180_000 });
    const r = JSON.parse(out);
    const count = (s) => r.findings.filter((f) => f.severity === s).length;
    cfg.baseline[e.id] = {
      at: new Date().toISOString(),
      verdict: r.verdict,
      danger: count("danger"),
      warning: count("warning"),
      info: count("info"),
      files: r.filesScanned,
      rules: [...new Set(r.findings.map((f) => f.rule))].sort(),
    };
    console.log(`${r.verdict} (${count("danger")} danger, ${count("warning")} review, ${r.filesScanned} files)`);
  } catch (err) {
    console.log(`failed: ${String(err.stderr || err.message).split("\n")[0].slice(0, 200)}`);
  }
}
writeFileSync(file, `${JSON.stringify(cfg, null, 2)}\n`);
