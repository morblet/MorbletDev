import { Gauge, Microscope, Radar, ShieldPlus } from "lucide-react";
import { features, type LaunchFeature } from "./config";

export interface Launch {
  key: LaunchFeature;
  href: string;
  name: string;
  /** One line that sells it: what the user gets. */
  line: string;
  /** A few words for menus. */
  blurb: string;
  icon: typeof Gauge;
  /** Environment flag that turns it on. */
  flag: string;
}

/** The four post-launch tools, in the order they are planned to go live. */
export const LAUNCHES: Launch[] = [
  { key: "score", href: "/score", name: "Wallet Security Score", blurb: "A to F for any wallet", line: "Any wallet gets a letter from A to F, and each lost point links to its fix.", icon: Gauge, flag: "NEXT_PUBLIC_FEATURE_SCORE" },
  { key: "autopsy", href: "/autopsy", name: "Drain Autopsy", blurb: "Replay a drain", line: "Start from an emptied wallet or one transaction and trace the signature, the transfers out and where the money went next.", icon: Microscope, flag: "NEXT_PUBLIC_FEATURE_AUTOPSY" },
  { key: "protect", href: "/protect", name: "Protect RPC", blurb: "RPC that says no", line: "One URL in your wallet settings, and every transaction is screened before it reaches a node.", icon: ShieldPlus, flag: "NEXT_PUBLIC_FEATURE_PROTECT_RPC" },
  { key: "watch", href: "/watch", name: "Skill Watch", blurb: "Known skills, checked often", line: "Well-known MCP servers and skills go through Skill Scan again on a timer, with a badge that flips if a result slips.", icon: Radar, flag: "NEXT_PUBLIC_FEATURE_SKILL_WATCH" },
];

export const isLive = (k: LaunchFeature) => features[k];
export const upcoming = () => LAUNCHES.filter((l) => !features[l.key]);
export const live = () => LAUNCHES.filter((l) => features[l.key]);
