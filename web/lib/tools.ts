import { Bot, FileSearch, Link2, ScanEye, ShieldCheck, Siren, Users, Wallet } from "lucide-react";

export interface Tool {
  href: string;
  name: string;
  short: string;
  line: string;
  /** A few words for menus. */
  blurb: string;
  icon: typeof Bot;
  group: "Agent code" | "Signing" | "Cleanup";
}

/** Every tool, grouped by where the risk shows up. */
export const TOOLS: Tool[] = [
  { href: "/scan", blurb: "Read agent code", name: "Skill Scan", short: "Scan", line: "Flags key theft and agent hijacks in a skill, MCP server or repo before it runs.", icon: FileSearch, group: "Agent code" },
  { href: "/warden", blurb: "Agent wallet with a ceiling", name: "Warden", short: "Warden", line: "Your agent spends inside a budget you set; anything bigger pauses for you.", icon: Bot, group: "Agent code" },
  { href: "/decode", blurb: "Hex to a sentence", name: "Sign Translator", short: "Decode", line: "Turns the wall of hex in a wallet prompt into who can move what.", icon: ScanEye, group: "Signing" },
  { href: "/link", blurb: "Test a URL first", name: "Link Check", short: "Links", line: "Tells you if a URL is a known phish or a near copy of a real brand.", icon: Link2, group: "Signing" },
  { href: "/safe", blurb: "Rebuild a multisig hash", name: "Safe Verifier", short: "Safe", line: "Recomputes a Safe hash on your device and spells out the transaction.", icon: Users, group: "Signing" },
  { href: "/wallet", blurb: "Close forgotten approvals", name: "Wallet Health", short: "Health", line: "Lists approvals and smart-account delegations still open, and closes them.", icon: ShieldCheck, group: "Cleanup" },
  { href: "/address", blurb: "Catch planted addresses", name: "Poison Guard", short: "Poison", line: "Marks the fake addresses dropped into your history to be copied by mistake.", icon: Wallet, group: "Cleanup" },
  { href: "/exit", blurb: "Evacuate a wallet", name: "Panic Button", short: "Exit", line: "Closes approvals, then moves tokens and ETH to a wallet you trust.", icon: Siren, group: "Cleanup" },
];

export const TOOL_GROUPS: { name: Tool["group"]; line: string }[] = [
  { name: "Agent code", line: "Skills and MCP servers often run on the same machine as your keys." },
  { name: "Signing", line: "A drain usually needs just one unreadable yes." },
  { name: "Cleanup", line: "Forgotten approvals and fake history entries sit there, waiting." },
];
