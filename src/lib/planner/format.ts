import { addMonths } from "@/lib/planner/simulate";

/** Whole pesos with grouping (₱125,430) — planner amounts are big enough
 * that centavos are noise. */
export function formatPhp(value: number): string {
  const sign = value < 0 ? "-" : "";
  return `${sign}₱${Math.abs(value).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;
}

/** "+12.3%" / "-4.0%". */
export function formatSignedPct(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
}

/** YYYY-MM-DD `years` before `today` (Feb 29 clamps to Feb 28). */
export function yearsBefore(today: string, years: number): string {
  return addMonths(today, -12 * years);
}
