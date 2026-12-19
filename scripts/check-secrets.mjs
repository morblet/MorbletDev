// Fails when an RPC/API key or private key shows up in source or in the client build output.
// Run after `next build` so web/.next/static is checked too.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dirname, "..");
const PATTERNS = [
  [/alchemy\.com\/v2\/[A-Za-z0-9_-]{10,}/, "Alchemy key"],
  [/infura\.io\/v3\/[a-f0-9]{32}/, "Infura key"],
  [/quiknode\.pro\/[a-f0-9]{20,}/, "QuickNode key"],
  [/helius-rpc\.com\/\?api-key=[A-Za-z0-9-]{10,}/, "Helius key"],
  [/drpc\.org\/[^"'\s]*[?&]dkey=/, "dRPC key"],
  [/etherscan\.io\/v2\/api[^"'\s]*apikey=[A-Z0-9]{20,}/, "Etherscan key in URL"],
  [/ETHERSCAN_API_KEY\s*=\s*[A-Z0-9]{20,}/, "Etherscan key"],
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, "PEM private key"],
  [/(?:private[_-]?key|PRIVATE_KEY)["'\s:=]+0x[a-fA-F0-9]{64}/, "EVM private key"],
  [/ghp_[A-Za-z0-9]{36}/, "GitHub token"],
  [/vercel_[A-Za-z0-9]{24,}/, "Vercel token"],
];
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "dist-standalone", ".vercel", "test", "coverage"]);
const hits = [];

function scan(dir, clientOnly = false) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || (!clientOnly && name.startsWith(".next"))) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) scan(p, clientOnly);
    else if (st.size < 5_000_000 && /\.(m?[jt]sx?|json|css|html|md|env|example|txt|ya?ml)$|^\.env/.test(name)) {
      const text = readFileSync(p, "utf8");
      for (const [re, label] of PATTERNS) if (re.test(text)) hits.push(`${relative(root, p)}: ${label}`);
    }
  }
}

for (const d of ["packages", "web", "scripts"]) scan(join(root, d));
scan(join(root, "web", ".next", "static"), true);
for (const f of readdirSync(root)) {
  const p = join(root, f);
  if (!statSync(p).isFile() || f === "package-lock.json") continue;
  const text = readFileSync(p, "utf8");
  for (const [re, label] of PATTERNS) if (re.test(text)) hits.push(`${f}: ${label}`);
}

if (hits.length) {
  console.error(`Possible secrets found:\n${[...new Set(hits)].join("\n")}`);
  process.exit(1);
}
console.log("check:secrets ok");
