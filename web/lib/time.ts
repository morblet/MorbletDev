/** "3 days ago" style text from a unix timestamp in seconds. */
export function ago(sec: number | undefined, now = Date.now()): string {
  if (!sec) return "unknown";
  const d = Math.max(0, Math.floor(now / 1000) - sec);
  if (d < 90) return "just now";
  if (d < 3600) return `${Math.round(d / 60)} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  if (d < 86400 * 60) return `${Math.round(d / 86400)} days ago`;
  if (d < 86400 * 365 * 2) return `${Math.round(d / (86400 * 30))} months ago`;
  return `${Math.round(d / (86400 * 365))} years ago`;
}

export function dateText(sec: number | undefined): string {
  if (!sec) return "";
  return new Date(sec * 1000).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
