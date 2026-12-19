import type { NextConfig } from "next";
import project from "../project.config.json";

/**
 * Old addresses (project.config.json "aliases") send every page to the same path on the current site with
 * a 308. /api/* keeps answering on the old host: browser extension 0.1.2 and older only has host permission
 * there.
 */
const site = new URL(process.env.NEXT_PUBLIC_SITE_URL || project.siteUrl);
const oldHosts = project.aliases.map((a) => new URL(a).host).filter((h) => h !== site.host);
const oldHostRedirects = oldHosts.flatMap((host) => [
  { source: "/", has: [{ type: "host" as const, value: host }], destination: `${site.origin}/`, permanent: true },
  { source: "/:path((?!api(?:/|$)).+)", has: [{ type: "host" as const, value: host }], destination: `${site.origin}/:path`, permanent: true },
]);

/**
 * Content Security Policy. The browser talks only to this site: chains are read through /api/rpc,
 * everything else through /api/*. Wallets are browser extensions and are not affected by connect-src.
 * Pages are static, so inline scripts (Next's bootstrap) need 'unsafe-inline'; no third-party script
 * origin is allowed. Dev mode also needs 'unsafe-eval' for fast refresh.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${process.env.NODE_ENV === "development" ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const config: NextConfig = {
  transpilePackages: ["@morblet/core"],
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  reactStrictMode: true,
  // Browsers ask for /favicon.ico on files without an HTML head (e.g. /morblet.mjs).
  async redirects() {
    return oldHostRedirects;
  },
  async rewrites() {
    // Share pages of a launch feature that is off answer a real 404 (the page's own notFound() would stream
    // with status 200 behind the root loading state).
    const off = (flag: string) => process.env[flag] !== "1";
    const hidden = [
      ...(off("NEXT_PUBLIC_FEATURE_SCORE") ? ["/score/:chain/:address/:rest*"] : []),
      ...(off("NEXT_PUBLIC_FEATURE_AUTOPSY") ? ["/autopsy/:chain/:target/:rest*"] : []),
    ];
    return {
      beforeFiles: hidden.map((source) => ({ source, destination: "/feature-off" })),
      afterFiles: [
        { source: "/favicon.ico", destination: "/icon.svg" },
        // Download links from before the rename keep working.
        { source: "/portcullis.mjs", destination: "/morblet.mjs" },
        { source: "/portcullis-extension.zip", destination: "/morblet-extension.zip" },
      ],
      fallback: [],
    };
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default config;
