/**
 * Colors for code that can't read CSS variables (the WebGL hero, the browser theme color).
 * Keep in sync with app/globals.css. These and globals.css are the only places hex colors may appear.
 */
export const THEME_COLOR = "#08070d";

export const SCENE = {
  brushBase: "#7a7890",
  metal: "#9d82ff",
  frame: "#3d355e",
  scan: "#b7a1ff",
  keyLight: "#e6dcff",
  rimLight: "#7cc4ff",
  ambient: "#ffffff",
  particle: "#857fa3",
  passA: "#b7a1ff",
  passB: "#ece9f7",
  caught: "#ff6b85",
  dust: "#5d5878",
} as const;

/** Link-preview images (rendered by next/og, which can't read CSS variables). Same values as globals.css. */
export const OG = {
  bg: "#08070d",
  raised: "#0e0c16",
  line: "#221f33",
  text: "#ece9f7",
  muted: "#9590ad",
  faint: "#6d6887",
  accent: "#9b7bff",
  accentStrong: "#b7a1ff",
  accentInk: "#140b33",
} as const;

/** Skill Watch badge (/badge/<id>.svg). Same values as globals.css: surface-2, text, clear, warning, danger, text-faint, bg. */
export const BADGE = {
  labelBg: "#1a1729",
  labelText: "#ece9f7",
  clear: "#6ee7b7",
  review: "#ffb454",
  danger: "#ff6b85",
  muted: "#6d6887",
  ink: "#08070d",
} as const;

/** Verdict colors for share images (next/og can't read CSS variables). Same values as globals.css. */
export const OG_VERDICT = {
  clear: "#6ee7b7",
  warning: "#ffb454",
  danger: "#ff6b85",
  info: "#7cc4ff",
} as const;
