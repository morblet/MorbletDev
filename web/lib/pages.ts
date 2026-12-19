import type { Metadata } from "next";
import { site } from "./config";

/** Title, search description and link-preview headline for every page. */
export const PAGES = {
  home: { path: "/", name: site.name, headline: "Nothing signed unseen.", headlineLines: ["Nothing signed", "unseen."], description: site.description },
  scan: {
    path: "/scan",
    name: "Skill Scan",
    headline: "Read the code your agent is about to trust.",
    description: "Point it at a skill, an MCP server or a GitHub repo. It flags key theft, data leaving the machine and prompts that take over the agent.",
  },
  wallet: {
    path: "/wallet",
    name: "Wallet Health",
    headline: "Old approvals, found and closed.",
    description: "Lists every token approval, Permit2 allowance and EIP-7702 delegation a wallet still carries, and closes the ones you pick.",
  },
  decode: {
    path: "/decode",
    name: "Sign Translator",
    headline: "Hex in, one sentence out.",
    description: "Drop in calldata, typed data, a message or a hash. Morblet says who gets to move what if you sign it.",
  },
  safe: {
    path: "/safe",
    name: "Safe Verifier",
    headline: "Your own copy of the Safe hash.",
    description: "Rebuilds a Safe multisig hash on your device and spells out the transaction behind it, so the signer screen has something to match.",
  },
  address: {
    path: "/address",
    name: "Poison Guard",
    headline: "Same first and last characters, wrong wallet.",
    description: "Finds addresses planted in your history to look like ones you use, and tests any address before money goes to it.",
  },
  link: {
    path: "/link",
    name: "Link Check",
    headline: "Is this site who it says it is?",
    description: "Runs a URL past a public phishing list and look-alike rules while your wallet stays disconnected.",
  },
  exit: {
    path: "/exit",
    name: "Panic Button",
    headline: "Get out fast, in the order that matters.",
    description: "For a wallet you no longer trust: approvals closed first, then tokens, then ETH, all landing in a wallet you pick.",
  },
  warden: {
    path: "/warden",
    name: "Warden",
    headline: "Give the agent a wallet. Keep the ceiling.",
    description: "An encrypted wallet on your machine that AI agents reach over MCP. Small spends inside your policy go through; the rest waits for you in the terminal.",
  },
  extension: {
    path: "/extension",
    name: "Browser extension",
    headline: "A checkpoint between the site and your wallet.",
    description: "An extension that holds each signing request, looks up the site, turns the request into a sentence and simulates the outcome, then hands it to your wallet if you say so.",
  },
  privacy: {
    path: "/privacy",
    name: "Privacy",
    headline: "Where your data goes. Short list.",
    description: "Every request the Morblet site and extension make, who receives it and how long it lives. There are no accounts and no trackers, and nothing is sold.",
  },
  autopsy: {
    path: "/autopsy",
    name: "Drain Autopsy",
    headline: "Reconstruct the drain, step by step.",
    description: "Give it an emptied wallet or one transaction. You get the approval or signature that let the thief in, each transfer out, the total and the next hops of the money.",
  },
  protect: {
    path: "/protect",
    name: "Protect RPC",
    headline: "An RPC that says no to drains.",
    description: "Swap one URL in your wallet settings. Each transaction is simulated and matched against scam lists and Warden rules first, and a dangerous one comes back refused, with the reason attached.",
  },
  score: {
    path: "/score",
    name: "Wallet Security Score",
    headline: "A letter grade for any wallet.",
    description: "From A to F, built on open approvals, EIP-7702 delegations, planted look-alikes and risky contracts. Every lost point comes with its fix.",
  },
  watch: {
    path: "/watch",
    name: "Skill Watch",
    headline: "The skills everyone installs, checked again and again.",
    description: "Well-known MCP servers and agent skills go back through Skill Scan on a timer. Each keeps its latest result and a badge that flips when things get worse.",
  },
  docs: {
    path: "/docs",
    name: "Docs",
    headline: "The manual, blind spots included.",
    description: "What each Morblet tool does, which sources it reads and where its view ends.",
  },
} as const;

export type PageKey = keyof typeof PAGES;

/** Page metadata with matching Open Graph and X card text. The image comes from the route's opengraph-image. */
export function pageMetadata(key: Exclude<PageKey, "home">): Metadata {
  const p = PAGES[key];
  const title = `${p.name} · ${site.name}`;
  return {
    title: p.name,
    description: p.description,
    alternates: { canonical: p.path },
    openGraph: { title, description: p.description, url: p.path, siteName: site.name, type: "website" },
    twitter: { card: "summary_large_image", title, description: p.description, ...(site.xHandle && { site: `@${site.xHandle}` }) },
  };
}
