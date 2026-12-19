# Chrome Web Store listing (also used for Edge Add-ons)

Everything the developer dashboard asks for, ready to paste. The owner creates the developer
account and pays the one-time registration fee; nothing here needs a key or an account.

## Package

- Upload: `packages/extension/release/morblet-extension-<version>-store.zip` (manifest at the zip root).
  Built by `npm run build -w @morblet/extension`, which also writes the developer zip the site serves.
- Manifest V3, `minimum_chrome_version` 111, one permission (`storage`), host access only to the Morblet API.
- The build points the extension at `siteUrl` in `project.config.json`. If the site moves to its own domain,
  rebuild before uploading so `host_permissions` matches.

## Store listing tab

**Name:** Morblet

**Summary (132 characters max, same as the manifest description):**
Checks every wallet signature and transaction before your wallet opens: phishing sites, plain words, and what leaves your wallet.

**Category:** Tools (Productivity › Tools). **Language:** English.

**Description:**

```
Most wallet drains happen in the second between a click and Confirm. Morblet checks every signature and transaction request before your wallet opens, so you don't have to remember to.

When a site asks your wallet to sign something, Morblet holds the request and shows:

• The site: matched against the open eth-phishing-detect list, look-alikes of real brands, and sign-in messages meant for a different site.
• The request in plain words: approvals, permits, Permit2, NFT approvals, batches (wallet_sendCalls), EIP-7702 delegations and blind hashes.
• What leaves your wallet: transactions are simulated against the chain as it is now, showing every token, NFT and ETH in or out and every approval granted.

Then you choose. Continue opens your wallet as usual, where you still confirm. Reject sends the site a normal rejection.

Works with browser wallets that use the standard provider (window.ethereum or EIP-6963). Simulations run on Ethereum, Base, Arbitrum, OP and Robinhood Chain; on other chains you still get the site check and the explanation.

Morblet never sees your keys and never signs anything. No account, no analytics. Free.

What it sends and why: https://morblet.vercel.app/privacy
How each check works: https://morblet.vercel.app/docs
```

**Images** (in this folder, made from the real build by `scripts/store-screenshots.mjs`):

| File | Size | Use |
|---|---|---|
| `icon-128.png` | 128×128 | Store icon |
| `review-phishing.png` | 1280×800 | Screenshot 1: a listed phishing domain asks for an unlimited USDC approval |
| `review-signin.png` | 1280×800 | Screenshot 2: sign-in message for a different site |
| `popup.png` | 1280×800 | Screenshot 3: the popup switch |
| `promo-small-440x280.png` | 440×280 | Small promo tile |

Regenerate after UI changes (Playwright from any folder; Edge or Chromium, since branded Chrome ignores `--load-extension`):

```
CHROME_CHANNEL=msedge PLAYWRIGHT=file:///<path>/node_modules/playwright/index.mjs node scripts/store-screenshots.mjs
```

**Official URL / Homepage:** https://morblet.vercel.app
**Support URL:** https://morblet.vercel.app/docs

## Privacy practices tab

**Single purpose:**
Check wallet signature and transaction requests made by web pages, and show the result to the user before the wallet opens.

**Permission justifications:**

- `storage`: keeps the on/off setting (local) and each request waiting for the user's choice (session storage, removed once the user chooses or closes the window).
- Host permission for the Morblet API (`https://morblet.vercel.app/*`): the three read-only checks (phishing list, function names, simulation).
- Content scripts on `http://*/*` and `https://*/*`: a wallet request can come from any site, so the check must be present on every page. The script only reacts to wallet request methods (eth_sendTransaction, wallet_sendCalls, eth_signTypedData*, personal_sign, eth_sign) and reads nothing else on the page.
- Remote code: **No.** All code ships in the package; the API returns data only.

**Data usage disclosures** (tick only these):

- *Website content*: the origin of a page that sends a wallet request, and the request itself (method, addresses, calldata). Sent to the Morblet API to run the check; not stored.
- Not collected: personally identifiable information, health, financial and payment information (no card or bank data; wallet addresses in requests are public chain data used only for the simulation), authentication information, personal communications, location, web history, user activity.

**Certify:** data is not sold, not used or transferred for purposes unrelated to the single purpose, and not used to determine creditworthiness.

**Privacy policy URL:** https://morblet.vercel.app/privacy

## Store-ready check (2026-12-19, version 0.1.5)

| Item | State |
|---|---|
| Manifest | V3, name Morblet, version 0.1.5, description 129 characters, `minimum_chrome_version` 111, `homepage_url` = siteUrl |
| Icons | 16, 32, 48, 128 px in the package (from `web/app/icon.svg`, the M monogram on a violet square); store icon `icon-128.png` 128×128 |
| Screenshots | 3 × 1280×800 (`review-phishing.png`, `review-signin.png`, `popup.png`), small promo tile 440×280 |
| Permissions | `storage` only, host access only to `https://morblet.vercel.app/*`, content scripts on http/https pages (justified above) |
| Privacy | `/privacy` on the site, single purpose and data disclosures above, no remote code |
| Reproducible | `npm run build:extension` gives the same site zip hash as `web/lib/extension-release.json` (`48b94ae1…0e60`) and store zip `f02a9476…7113` |

## What the owner does to publish

1. Create a Chrome Web Store developer account at https://chrome.google.com/webstore/devconsole with the Google account that should own the listing, and pay the one-time registration fee (US$5). Turn on 2-step verification (required).
2. In the developer console: **New item** → upload `packages/extension/release/morblet-extension-0.1.5-store.zip`.
3. Store listing tab: paste name, summary, description, category, language and upload the images from the table above. Official URL and support URL as listed.
4. Privacy practices tab: paste the single purpose, the four justifications, tick only *Website content*, tick the three certifications, paste the privacy policy URL.
5. Distribution: Public, all regions. Submit for review (usually a few days for a new developer; broad host access can take longer).
6. Optional, Edge: create a Microsoft Partner Center account (free) at https://partner.microsoft.com/dashboard/microsoftedge, upload the same store zip and paste the same texts.
7. When the listing is public, set its URL as below, then deploy.

## After it is published

1. Put the listing URL in `project.config.json` → `extension.chromeWebStoreUrl` (must be on `chromewebstore.google.com`), and the Edge one in `edgeAddonsUrl` if published there. Or set `NEXT_PUBLIC_EXTENSION_CHROME_URL` / `NEXT_PUBLIC_EXTENSION_EDGE_URL` in Vercel.
2. Rebuild and deploy the site. `/extension` and the home page then show **Add to Chrome** as the main button; the zip leaves those pages and stays only in the developer section of `/docs` (`/docs#extension-dev`).
3. If the site moves to its own domain, rebuild the extension first (its API host and `host_permissions` come from `siteUrl`), bump the version, and upload the new store zip as an update.
