import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { CHAINS } from "@morblet/core";
import { site } from "./config";
import { PAGES, type PageKey } from "./pages";
import { MARK_PATH } from "./mark";
import { OG } from "./tokens";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_TYPE = "image/png";

export function ogAlt(key: PageKey): string {
  const p = PAGES[key];
  return key === "home" ? `${site.name}: ${p.headline} ${site.tagline}` : `${p.name} by ${site.name}: ${p.headline}`;
}

const font = (file: string) => readFile(join(process.cwd(), "assets/og", file));

/** The mark from lib/mark.ts, drawn at any size. */
function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <rect width="32" height="32" fill={OG.accent} />
      <path d={MARK_PATH} fill={OG.accentInk} fillRule="evenodd" />
    </svg>
  );
}

export async function ogImage(key: PageKey): Promise<ImageResponse> {
  const p = PAGES[key];
  const [regular, bold, mono] = await Promise.all([
    font("schibsted-grotesk-latin-400-normal.woff"),
    font("schibsted-grotesk-latin-700-normal.woff"),
    font("jetbrains-mono-latin-400-normal.woff"),
  ]);
  const host = new URL(site.url).host;
  const chains = CHAINS.map((c) => c.name).join("  ·  ");
  const isHome = key === "home";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: OG.bg, color: OG.text, fontFamily: "Schibsted" }}>
        {/* Soft glow behind the mark: stacked soft discs (next/og draws radial gradients as a clipped box) */}
        {[920, 840, 760, 680, 600, 530, 460, 400, 345].map((d) => (
          <div
            key={d}
            style={{ position: "absolute", right: 205 - d / 2, top: 315 - d / 2, width: d, height: d, borderRadius: 9999, background: `${OG.accent}05` }}
          />
        ))}
        {[760, 600, 440].map((d) => (
          <div
            key={d}
            style={{ position: "absolute", right: 205 - d / 2, top: 315 - d / 2, width: d, height: d, borderRadius: 9999, border: `1.5px solid ${OG.line}` }}
          />
        ))}
        <div style={{ position: "absolute", right: 55, top: 165, display: "flex" }}>
          <Mark size={300} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "64px 72px", width: 840 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Mark size={48} />
            <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: -0.5 }}>{site.name}</div>
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            {!isHome && (
              <div style={{ fontFamily: "Mono", fontSize: 24, color: OG.accent, letterSpacing: 3, textTransform: "uppercase", marginBottom: 22 }}>{p.name}</div>
            )}
            {key === "home" ? (
              PAGES.home.headlineLines.map((line) => (
                <div key={line} style={{ fontSize: 92, fontWeight: 700, lineHeight: 1.02, letterSpacing: -3 }}>
                  {line}
                </div>
              ))
            ) : (
              <div style={{ fontSize: 62, fontWeight: 700, lineHeight: 1.06, letterSpacing: -1.5 }}>{p.headline}</div>
            )}
            {isHome && <div style={{ fontSize: 28, color: OG.muted, marginTop: 26, lineHeight: 1.3 }}>{site.tagline}</div>}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontFamily: "Mono", fontSize: 19 }}>
            <div style={{ color: OG.faint }}>{chains}</div>
            <div style={{ color: OG.muted }}>{host}</div>
          </div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts: [
        { name: "Schibsted", data: regular, weight: 400, style: "normal" },
        { name: "Schibsted", data: bold, weight: 700, style: "normal" },
        { name: "Mono", data: mono, weight: 400, style: "normal" },
      ],
    },
  );
}
