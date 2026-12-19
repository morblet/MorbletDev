import type { Metadata, Viewport } from "next";
import { Big_Shoulders, JetBrains_Mono, Schibsted_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { site } from "@/lib/config";
import { THEME_COLOR } from "@/lib/tokens";

const text = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-text", display: "swap" });
// Display face: Big Shoulders, a condensed grotesk drawn from Chicago ironwork and signage (OFL).
const display = Big_Shoulders({ subsets: ["latin"], variable: "--font-disp", display: "swap", axes: ["opsz"] });
const code = JetBrains_Mono({ subsets: ["latin"], variable: "--font-code", display: "swap", weight: ["400", "500"] });

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: `${site.name}: nothing signed unseen`, template: `%s · ${site.name}` },
  description: site.description,
  openGraph: { title: `${site.name}: nothing signed unseen`, description: site.description, url: site.url, siteName: site.name, type: "website" },
  twitter: { card: "summary_large_image", title: `${site.name}: nothing signed unseen`, description: site.description, ...(site.xHandle && { site: `@${site.xHandle}` }) },
};

export const viewport: Viewport = { themeColor: THEME_COLOR, colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${text.variable} ${display.variable} ${code.variable}`}>
      <body className="font-sans text-text antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-[var(--radius-ctl)] focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-ink">
          Skip to content
        </a>
        <Providers>
          <Nav xUrl={site.xUrl} githubUrl={site.githubUrl} />
          <main id="main">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
