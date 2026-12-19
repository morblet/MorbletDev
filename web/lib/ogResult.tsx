import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { site } from "./config";
import { MARK_PATH } from "./mark";
import { OG, OG_VERDICT } from "./tokens";
import { OG_SIZE } from "./og";

const font = (file: string) => readFile(join(process.cwd(), "assets/og", file));

export interface ResultCard {
  eyebrow: string;
  /** Large text on the right (a grade letter or a short amount). */
  big?: string;
  bigColor?: keyof typeof OG_VERDICT;
  title: string;
  lines: string[];
  footer: string;
}

/** Share image for a live result (a score or an autopsy). Only real values go in; failures use the page's static card. */
export async function resultImage(card: ResultCard): Promise<ImageResponse> {
  const [regular, bold, mono] = await Promise.all([
    font("schibsted-grotesk-latin-400-normal.woff"),
    font("schibsted-grotesk-latin-700-normal.woff"),
    font("jetbrains-mono-latin-400-normal.woff"),
  ]);
  const host = new URL(site.url).host;
  const color = card.bigColor ? OG_VERDICT[card.bigColor] : OG.accent;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: OG.bg, color: OG.text, fontFamily: "Schibsted", padding: "60px 72px", flexDirection: "column", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <svg width={44} height={44} viewBox="0 0 32 32">
            <rect width="32" height="32" fill={OG.accent} />
            <path d={MARK_PATH} fill={OG.accentInk} fillRule="evenodd" />
          </svg>
          <div style={{ fontSize: 30, fontWeight: 700 }}>{site.name}</div>
          <div style={{ fontFamily: "Mono", fontSize: 20, color: OG.accent, letterSpacing: 3, textTransform: "uppercase", marginLeft: 18 }}>{card.eyebrow}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 40 }}>
          <div style={{ display: "flex", flexDirection: "column", maxWidth: card.big ? 720 : 1050 }}>
            <div style={{ fontSize: 58, fontWeight: 700, lineHeight: 1.06, letterSpacing: -1.5 }}>{card.title}</div>
            {card.lines.slice(0, 3).map((l) => (
              <div key={l} style={{ fontSize: 26, color: OG.muted, marginTop: 14, lineHeight: 1.3 }}>
                {l}
              </div>
            ))}
          </div>
          {card.big && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 300, height: 300, border: `3px solid ${color}`, borderRadius: 4, fontSize: card.big.length > 3 ? 72 : 220, fontWeight: 700, color }}>{card.big}</div>
          )}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "Mono", fontSize: 19, color: OG.faint }}>
          <div>{card.footer}</div>
          <div style={{ color: OG.muted }}>{host}</div>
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
