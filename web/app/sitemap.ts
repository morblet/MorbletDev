import type { MetadataRoute } from "next";
import { site, features, type LaunchFeature } from "@/lib/config";
import { PAGES } from "@/lib/pages";

export const dynamic = "force-static";

const LAUNCH: Record<string, LaunchFeature> = { "/autopsy": "autopsy", "/protect": "protect", "/score": "score", "/watch": "watch" };

/** Every public page on the current address. A post-launch tool is listed once its flag is on. */
export default function sitemap(): MetadataRoute.Sitemap {
  return Object.values(PAGES)
    .filter((p) => !LAUNCH[p.path] || features[LAUNCH[p.path]!])
    .map((p) => ({ url: new URL(p.path, site.url).href }));
}
