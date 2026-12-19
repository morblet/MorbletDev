// Builds the extension into dist/ and packs web/public/morblet-extension.zip.
// Colors and the logo come from the web app (one source): web/app/globals.css, web/app/icon.svg, web/lib/mark.ts.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import sharp from "sharp";

const here = import.meta.dirname;
const root = join(here, "..", "..");
const web = join(root, "web");
const dist = join(here, "dist");
const pkg = JSON.parse(readFileSync(join(here, "package.json"), "utf8"));
const config = JSON.parse(readFileSync(join(root, "project.config.json"), "utf8"));
const API = (process.env.MORBLET_API || config.siteUrl).replace(/\/$/, "");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// Scripts
const common = { bundle: true, minify: true, target: "chrome120", legalComments: "none", define: { __API__: JSON.stringify(API) }, logLevel: "warning" };
await build({ ...common, entryPoints: { inpage: "src/inpage.ts", bridge: "src/bridge.ts", review: "src/review.ts", popup: "src/popup.ts" }, outdir: dist, format: "iife", absWorkingDir: here });
await build({ ...common, entryPoints: { background: "src/background.ts" }, outdir: dist, format: "esm", absWorkingDir: here });

// Theme: the :root block of the site's design tokens.
const globals = readFileSync(join(web, "app", "globals.css"), "utf8");
const rootBlock = /:root\s*\{[^}]*\}/.exec(globals);
if (!rootBlock) throw new Error("No :root block in web/app/globals.css");
writeFileSync(join(dist, "theme.css"), `/* Generated from web/app/globals.css */\n${rootBlock[0]}\n`);

// Pages, with the logo mark inlined.
const markSrc = readFileSync(join(web, "lib", "mark.ts"), "utf8");
const markPath = [...markSrc.slice(markSrc.indexOf("MARK_PATH")).matchAll(/"([^"]+)"/g)].map((m) => m[1]).join("");
const markSvg = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" fill="currentColor"/><path fill="var(--accent-ink)" fill-rule="evenodd" d="${markPath}"/></svg>`;
for (const f of readdirSync(join(here, "src", "static"))) {
  const text = readFileSync(join(here, "src", "static", f), "utf8");
  writeFileSync(join(dist, f), f.endsWith(".html") ? text.replace("<!--MARK-->", markSvg) : text);
}

// Icons from the site favicon.
mkdirSync(join(dist, "icons"));
const icon = readFileSync(join(web, "app", "icon.svg"));
for (const size of [16, 32, 48, 128]) {
  await sharp(icon, { density: Math.ceil((72 * size) / 32) * 2 }).resize(size, size).png().toFile(join(dist, "icons", `${size}.png`));
}
const icons = Object.fromEntries([16, 32, 48, 128].map((s) => [String(s), `icons/${s}.png`]));

const pages = ["http://*/*", "https://*/*"];
const manifest = {
  manifest_version: 3,
  name: config.name,
  version: pkg.version,
  short_name: config.name,
  // Store summary: at most 132 characters.
  description: "Checks every wallet signature and transaction before your wallet opens: phishing sites, plain words, and what leaves your wallet.",
  // Content scripts in the page's MAIN world need Chrome 111.
  minimum_chrome_version: "111",
  icons,
  action: { default_popup: "popup.html", default_icon: icons, default_title: config.name },
  background: { service_worker: "background.js", type: "module" },
  permissions: ["storage"],
  host_permissions: [`${API}/*`],
  content_scripts: [
    { matches: pages, js: ["inpage.js"], run_at: "document_start", world: "MAIN", all_frames: true },
    { matches: pages, js: ["bridge.js"], run_at: "document_start", all_frames: true },
  ],
  homepage_url: config.siteUrl,
};
writeFileSync(join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

// Zip (stored, no compression needed for a few hundred KB), with fixed timestamps so the hash is stable.
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function files(dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
}
const DOS_TIME = 0;
const DOS_DATE = (2026 - 1980) << 9 | (1 << 5) | 1;
/** Stored zip of dist/. `prefix` is the folder inside the zip ("" puts manifest.json at the root, as the Chrome Web Store wants). */
function pack(prefix) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const f of files(dist)) {
    const name = Buffer.from(`${prefix}${relative(dist, f).split("\\").join("/")}`);
    const data = readFileSync(f);
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(0, 8);
    head.writeUInt16LE(DOS_TIME, 10); head.writeUInt16LE(DOS_DATE, 12); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(name.length, 26); head.writeUInt16LE(0, 28);
    local.push(head, name, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
    c.writeUInt16LE(DOS_TIME, 12); c.writeUInt16LE(DOS_DATE, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  const count = central.length / 2;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}
const zip = pack("morblet-extension/");

if (API !== config.siteUrl.replace(/\/$/, "")) {
  console.log(`Built for ${API} (not packed: only the production build goes to the site).`);
} else {
  writeFileSync(join(web, "public", "morblet-extension.zip"), zip);
  const sha256 = createHash("sha256").update(zip).digest("hex");
  writeFileSync(join(web, "lib", "extension-release.json"), `${JSON.stringify({ version: pkg.version, file: "/morblet-extension.zip", bytes: zip.length, sha256 }, null, 2)}\n`);
  console.log(`morblet-extension.zip ${(zip.length / 1024).toFixed(0)} KB sha256 ${sha256}`);
  // Upload package for the Chrome Web Store / Edge Add-ons dashboards (not served by the site).
  const store = pack("");
  mkdirSync(join(here, "release"), { recursive: true });
  const storeName = `morblet-extension-${pkg.version}-store.zip`;
  writeFileSync(join(here, "release", storeName), store);
  console.log(`release/${storeName} ${(store.length / 1024).toFixed(0)} KB sha256 ${createHash("sha256").update(store).digest("hex")}`);
}
if (!existsSync(join(dist, "manifest.json"))) throw new Error("build failed");
