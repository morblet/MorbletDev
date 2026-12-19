# Design

## Direction

Security tool for crypto users and agent builders. Feels **calm, exact, trustworthy**. Built from a violet-black base ("Void") with one violet accent. Memorable for **the iron gate that lets good traffic through and catches the bad** (home hero, WebGL) and the matching gate logo.

**Material (since 2026-12-16, review PC-4): the iron gate lattice.** Crossed bars with a rivet at each joint and teeth on the lower edge, in `web/app/globals.css`: `.pc-lattice` (hero background, section mark), `.pc-teeth`, `.pc-rail` (divider on top of the banded sections), `.pc-mark` (lattice tile before every section label), `.pc-bars` (iron bars inside primary and danger buttons that lift on hover, like the gate), `.pc-gate` (opening moment). Headings carry no coloured word.

## Tokens

All colors live in `web/app/globals.css` (`:root`) and, for WebGL/meta only, `web/lib/tokens.ts`. `npm run check:colors` fails on hex anywhere else.

| Token | Value | Use |
|---|---|---|
| `--bg` / `--bg-raised` / `--surface` / `--surface-2` | `#08070d` / `#0e0c16` / `#121020` / `#1a1729` | Page, cards, inputs |
| `--line` / `--line-strong` | `#221f33` / `#2f2b45` | Borders |
| `--text` / `--text-muted` / `--text-faint` | `#ece9f7` / `#9590ad` / `#6d6887` | Text levels |
| `--accent` / `--accent-strong` / `--accent-ink` | `#9b7bff` / `#b7a1ff` / `#140b33` | Primary action, accent (Tailwind `text-accent`, `bg-accent`) |
| `--danger` / `--warning` / `--clear` / `--info` (+ `-bg`) | `#ff6b85` / `#ffb454` / `#6ee7b7` / `#7cc4ff` | Verdicts and severities only |

Type: **Big Shoulders** (display, `.pc-display`, weight 800: hero h1 112 px at desktop / 68 px at 375, section h2 60 to 80 px, page titles 56 px), Schibsted Grotesk (text), JetBrains Mono (addresses, hashes, code). Radius: cards 3px, controls 2px, chips and dots 1 to 2px; no pills or circles (chain logos keep their own shape). Floor: display type 72 to 115 px, corners 0 to 3 px.

## Components worth reusing (`web/components/ui.tsx`)

`Button` (primary/secondary/ghost/danger, loading), `VerdictBanner` (clear/review/danger with one sweep), `FlagList`, `SeverityTag`, `AddressChip` (copy + explorer), `ErrorBox` (with retry), `Skeleton`, `PageHeader`. `AddressForm` (chain + address, prefills connected wallet), `ChainPicker`, `ConnectButton`, `CliInstall`.

## States

Every tool shows: empty (what gets checked), loading (skeleton), error (message + Try again, never stale data), partial (e.g. "latest only", "N couldn't be read"), result. Wallet actions show: Confirm in wallet → Confirming → Done / error text, with explorer link.

## Copy glossary

- Verdicts: "Nothing unusual found" (never "safe"), "Review before you continue", "Danger" / "Don't install this" / "Don't sign this".
- "Approval", "spender", "revoke"; "smart-account code (EIP-7702)"; "look-alike address".
- Trust line: "Read-only by default. This site never holds your keys or funds. Every transaction is signed in your own wallet."

## Motion

Hero gate (`components/HeroGate.tsx`): WebGL gate, particles pass through the grille and a few are caught; a scan line sweeps down. Pauses off-screen and in hidden tabs, single still frame with reduced motion. Results rise in (`hf-rise`) and the verdict banner sweeps once. No motion on data refresh.

Opening moment: on the home hero the lattice gate (`.pc-gate`) is down when the page appears, holds about 0.15 s and lifts by 0.9 s after first paint while the headline rises in (`.pc-reveal`). CSS only, so it runs without JavaScript. With `prefers-reduced-motion` the gate is not drawn, the headline does not move and button bars stay still.

## Assets

- Chain logos (`web/public/logos/chains/`), official marks, shown with their own shape (never cropped to a circle): Base = The Square from github.com/base/brand-kit; Arbitrum = hexagon from OffchainLabs/arbitrum-docs; OP = token logo from ethereum-optimism/ethereum-optimism.github.io; Ethereum = diamond from trustwallet/assets; Robinhood = feather from icons.llamao.fi.
- Logo: M monogram, a dark M (`--accent-ink`) on a violet square (`--accent`); the M is one path in `lib/mark.ts` (dot as an evenodd hole), used by `components/Logo.tsx`, `app/icon.svg` (favicon, keep in step) and the link previews.
- Link previews: `app/**/opengraph-image.tsx` render 1200×630 PNGs at build time from `lib/og.tsx`; headlines live in `lib/pages.ts`. Fonts in `web/assets/og` (Schibsted Grotesk, JetBrains Mono, OFL).
