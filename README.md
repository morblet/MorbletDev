# Morblet

A second look at everything you sign. Morblet scans agent skills and repos for wallet-stealing code, explains what a wallet asks you to sign, finds risky approvals, and gives AI agents a wallet with limits.

| Tool | What it does |
|---|---|
| Skill Scan | Checks an agent skill, MCP server or repo for key theft, exfiltration, hidden agent instructions and remote code. Web, CLI and CI (exit code 2 on danger). |
| Warden | Local MCP wallet for agents. Sends inside your limits, holds anything else for `morblet warden approve <id>`. Refuses 7702 delegations and blind hashes. |
| Sign Translator | Decodes calldata, EIP-712 typed data, messages and hashes into plain words with risk flags. |
| Link Check | Open eth-phishing-detect list plus typo-squat, brand, punycode and shortener rules. |
| Safe Verifier | Computes Safe tx / domain / message hashes locally and decodes the call. |
| Wallet Health | Open approvals (ERC-20, NFT, Permit2) and EIP-7702 delegation, with one-click revoke. |
| Poison Guard | Look-alike addresses planted in your history; check an address before you send. |
| Panic Button | Revokes approvals and moves tokens and ETH to a safe wallet, in order. Blocks destinations with unknown 7702 code. |

Chains: Ethereum, Base, Arbitrum, OP Mainnet, Robinhood Chain.

## CLI

```
node morblet.mjs scan ./my-skill            # or a GitHub URL
node morblet.mjs explain 0x095ea7b3…  --to 0x… --chain 8453
node morblet.mjs safe-hash --chain 8453 --safe 0x… --to 0x… --nonce 7
node morblet.mjs link https://example.com
node morblet.mjs warden init | info | mcp | pending | approve <id> | reject <id>
```

`morblet.mjs` is served by the website (single file, Node 20+, SHA-256 shown on the download page). Once `morblet-cli` is on npm: `npx morblet-cli …`.

## Development

Node 20.9 or newer.

```
npm install
npm run dev              # website on http://localhost:3000
npm test                 # core, CLI, extension and web tests
npm run typecheck
npm run lint
npm run build            # CLI bundle, then the website
npm run build:extension  # browser extension zip
```

Copy `.env.example` to `web/.env.local` for optional settings such as RPC URLs.
