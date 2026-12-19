export type Severity = "danger" | "warning" | "info";

/** Overall result of any check. Morblet never says "safe": it says what it checked. */
export type Verdict = "clear" | "review" | "danger";

export interface Flag {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
}

export function verdictOf(flags: { severity: Severity }[]): Verdict {
  if (flags.some((f) => f.severity === "danger")) return "danger";
  if (flags.some((f) => f.severity === "warning")) return "review";
  return "clear";
}

export const SEVERITY_RANK: Record<Severity, number> = { danger: 0, warning: 1, info: 2 };

export function sortFlags<T extends { severity: Severity }>(flags: T[]): T[] {
  return [...flags].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}
