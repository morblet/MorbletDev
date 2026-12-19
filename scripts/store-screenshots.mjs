// Store images for the Chrome Web Store / Edge Add-ons listing, from the real extension build.
// Loads packages/extension/dist in Chromium, opens the review window for real requests (checked
// live against the Morblet API) and the popup, then frames them at 1280x800 with the site colors.
//
// Playwright is not a project dependency. Install it anywhere and point PLAYWRIGHT at it:
//   PLAYWRIGHT=file:///C:/path/to/node_modules/playwright/index.mjs node scripts/store-screenshots.mjs
// Output: packages/extension/store/*.png
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { encodeFunctionData, erc20Abi, getAddress, keccak256, maxUint256, toHex } from "viem";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");

/** The store wants screenshots and promo tiles as 24-bit PNG without an alpha channel. */
const noAlpha = (png) => sharp(png).removeAlpha().png().toBuffer();
const root = join(import.meta.dirname, "..");
const dist = join(root, "packages", "extension", "dist");
const out = join(root, "packages", "extension", "store");
mkdirSync(out, { recursive: true });
const config = JSON.parse(readFileSync(join(root, "project.config.json"), "utf8"));
const API = config.siteUrl.replace(/\/$/, "");

const css = readFileSync(join(root, "web", "app", "globals.css"), "utf8");
const token = (name) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i").exec(css)[1];
const C = { bg: token("bg"), raised: token("bg-raised"), line: token("line-strong"), text: token("text"), muted: token("text-muted"), accent: token("accent") };

// A domain from the current open eth-phishing-detect list: the newest one with a bait word
// (claim, airdrop, ...) that doesn't borrow a wallet brand.
const raw = await (await fetch("https://raw.githubusercontent.com/MetaMask/eth-phishing-detect/main/src/config.json")).json();
const listed = [...raw.blacklist].reverse().find((d) => /claim|airdrop|reward|migrat|restore|recover|validat|giveaway/i.test(d) && !/metamask|rabby|phantom|coinbase|trust|okx/i.test(d));
if (!listed) throw new Error("Could not read the phishing list");
console.log(`listed domain: ${listed}`);

const FROM = "0x000000000000000000000000000000000000dEaD";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
// Same request the home page replays: the spender is derived from the listed domain.
const SPENDER = getAddress(`0x${keccak256(toHex(listed)).slice(-40)}`);
const now = Date.now();

const REQUESTS = [
  {
    file: "review-phishing",
    headline: ["Stops the request", "before your wallet opens."],
    sub: `A site on the phishing list asks for an unlimited USDC approval. Checked live at ${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    req: {
      id: "store-1",
      method: "eth_sendTransaction",
      params: [{ from: FROM, to: USDC_BASE, value: "0x0", data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [SPENDER, maxUint256] }) }],
      origin: `https://${listed}`,
      href: `https://${listed}/`,
      chainId: "0x2105",
      at: now,
    },
  },
  {
    file: "review-signin",
    headline: ["Reads every signature", "in plain words."],
    sub: "A page asks you to sign in to a different site: a known way to take over accounts.",
    req: {
      id: "store-2",
      method: "personal_sign",
      params: [
        `0x${Buffer.from(`app.example.org wants you to sign in with your Ethereum account:\n${FROM}\n\nSign in to continue.\n\nURI: https://app.example.org\nVersion: 1\nChain ID: 8453\nNonce: 7f3k2m9q\nIssued At: ${new Date(now).toISOString()}`).toString("hex")}`,
        FROM,
      ],
      origin: `https://${listed}`,
      href: `https://${listed}/`,
      chainId: "0x2105",
      at: now,
    },
  },
];

const ctx = await chromium.launchPersistentContext("", {
  channel: process.env.CHROME_CHANNEL ?? "chromium",
  headless: true,
  deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, "--disable-features=DisableLoadExtensionCommandLineSwitch"],
});
let [worker] = ctx.serviceWorkers();
if (!worker) worker = await ctx.waitForEvent("serviceworker");
const extId = new URL(worker.url()).host;

async function shot(url, w, h, waitFor) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: w, height: h });
  await page.goto(url);
  // Extension pages forbid eval, so wait with a selector instead of a function.
  if (waitFor) await page.locator(waitFor).first().waitFor({ timeout: 45_000 });
  await page.waitForTimeout(600);
  const png = await page.screenshot();
  await page.close();
  return png;
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
async function frame(png, headline, sub, name) {
  const W = 1280;
  const H = 800;
  const img = await sharp(png).resize({ width: 470, height: 680, fit: "inside" }).png().toBuffer();
  const meta = await sharp(img).metadata();
  const left = W - meta.width - 96;
  const wrap = (t, n) => t.split(" ").reduce((a, w) => ((a.at(-1) ?? "").length + w.length > n ? [...a, w] : [...a.slice(0, -1), `${a.at(-1) ? `${a.at(-1)} ` : ""}${w}`]), []);
  const subLines = wrap(sub, 46);
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="${C.bg}"/>
    <rect x="${left - 1}" y="${(H - meta.height) / 2 - 1}" width="${meta.width + 2}" height="${meta.height + 2}" fill="${C.line}"/>
    <text x="96" y="150" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="20" fill="${C.accent}" letter-spacing="3">MORBLET</text>
    ${headline.map((l, i) => `<text x="96" y="${250 + i * 64}" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="54" font-weight="700" fill="${C.text}">${esc(l)}</text>`).join("")}
    ${subLines.map((l, i) => `<text x="96" y="${430 + i * 34}" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="22" fill="${C.muted}">${esc(l)}</text>`).join("")}
  </svg>`;
  const outPng = await sharp(Buffer.from(svg))
    .composite([{ input: img, left, top: Math.round((H - meta.height) / 2) }])
    .png()
    .toBuffer();
  writeFileSync(join(out, `${name}.png`), await noAlpha(outPng));
  console.log(`store/${name}.png`);
}

for (const r of REQUESTS) {
  await worker.evaluate(async (p) => chrome.storage.session.set({ [`req:${p.id}`]: { ...p, tabId: 1, frameId: 0 } }), r.req);
  const png = await shot(`chrome-extension://${extId}/review.html?id=${r.req.id}`, 440, 720, ".banner:not(.checking)");
  await frame(png, r.headline, r.sub, r.file);
}

const popup = await shot(`chrome-extension://${extId}/popup.html`, 320, 360);
await frame(popup, ["Never sees your keys.", "Never signs anything."], "One switch. The extension only reads wallet requests, and your wallet still asks you to confirm.", "popup");

// Small promo tile (440x280) and store icon (128x128).
const icon = readFileSync(join(root, "web", "app", "icon.svg"));
const mark = await sharp(icon, { density: 400 }).resize(96, 96).png().toBuffer();
const tile = `<svg width="440" height="280" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="${C.bg}"/>
  <text x="40" y="190" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="40" font-weight="700" fill="${C.text}">Morblet</text>
  <text x="40" y="228" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="19" fill="${C.muted}">Check before you sign.</text></svg>`;
writeFileSync(join(out, "promo-small-440x280.png"), await noAlpha(await sharp(Buffer.from(tile)).composite([{ input: mark, left: 40, top: 44 }]).png().toBuffer()));
writeFileSync(join(out, "icon-128.png"), readFileSync(join(dist, "icons", "128.png")));
console.log("store/promo-small-440x280.png, store/icon-128.png");

await ctx.close();
