export type VerdictKind = "edge" | "inconsistent" | "no-edge" | "inconclusive";

/** verdict() strings (realistic-backtest.ts) start with a fixed keyword; map
 * it to a kind the UI can style without re-parsing prose. */
export function verdictKind(verdict: string): VerdictKind {
  if (verdict.startsWith("EDGE")) return "edge";
  if (verdict.startsWith("INCONSISTENT")) return "inconsistent";
  if (verdict.startsWith("NO EDGE")) return "no-edge";
  return "inconclusive";
}
