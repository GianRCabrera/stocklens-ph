import { buyFeePhp, dividendWithholdingRate } from "@/lib/market/pse-fees";
import type { PlannerBar, PlannerDividend } from "@/lib/planner/simulate";

/**
 * "₱1M in 10 years: how much a month?" There's no honest single answer, so
 * this gives three, from the stock's own history: the monthly amount that
 * reaches the goal if returns match its weaker (25th percentile), typical
 * (median) or stronger (75th percentile) stretches.
 *
 * Returns are price change over every N-year stretch in the data (N = the
 * goal's length, capped at 3 so a 5-year history still has many
 * stretches), annualized, plus the dividend yield the stock pays now after
 * tax. Dividend history only goes back about a year, which is why today's
 * yield stands in for past dividends. Overlapping stretches share most of
 * their days, so this is a sense of the range, not a forecast.
 */

export const GOAL_MAX_WINDOW_YEARS = 3;
/** Fewer stretches than this and the percentiles mean little. */
export const GOAL_MIN_SAMPLES = 60;

export type GoalScenarioKey = "weak" | "typical" | "strong";

export type GoalScenario = {
  key: GoalScenarioKey;
  /** Annualized, dividends included. */
  annualReturnPct: number;
  /** To put in each month, buying fees included; 0 if the starting
   * amount alone gets there. */
  monthlyPhp: number;
  /** What that monthly amount adds up to over the goal. */
  totalPutInPhp: number;
};

export type GoalResult = {
  windowYears: number;
  samples: number;
  /** First and last start dates of the stretches used. */
  from: string;
  to: string;
  dividendYieldPct: number;
  scenarios: GoalScenario[];
};

function addYears(iso: string, years: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

export function goalWindowYears(goalYears: number): number {
  return Math.max(1, Math.min(GOAL_MAX_WINDOW_YEARS, Math.floor(goalYears)));
}

/** Net dividends over the last 12 months ÷ the latest close. */
export function trailingNetYield(
  bars: PlannerBar[],
  dividends: PlannerDividend[],
  ticker: string,
): number {
  const last = bars.at(-1);
  if (!last || !(last.close > 0)) return 0;
  const yearAgo = addYears(last.tradeDate, -1);
  const gross = dividends
    .filter((d) => d.exDate > yearAgo && d.exDate <= last.tradeDate)
    .reduce((s, d) => s + d.amountPerShare, 0);
  return (gross * (1 - dividendWithholdingRate(ticker))) / last.close;
}

/** Annualized price return of every `windowYears` stretch, one per start
 * day, plus `dividendYield`. Bars must be ascending by date. */
export function rollingAnnualReturns(
  bars: PlannerBar[],
  windowYears: number,
  dividendYield: number,
): { returns: number[]; from: string | null; to: string | null } {
  const returns: number[] = [];
  let from: string | null = null;
  let to: string | null = null;
  let j = 0;
  for (let i = 0; i < bars.length; i++) {
    const start = bars[i]!;
    if (!(start.close > 0)) continue;
    const endDate = addYears(start.tradeDate, windowYears);
    if (j < i) j = i;
    while (j < bars.length && bars[j]!.tradeDate < endDate) j++;
    if (j >= bars.length) break;
    const end = bars[j]!;
    returns.push(Math.pow(end.close / start.close, 1 / windowYears) - 1 + dividendYield);
    from ??= start.tradeDate;
    to = start.tradeDate;
  }
  return { returns, from, to };
}

/** Linear-interpolated percentile (0–1) of an ascending array. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Monthly amount (before fees) that grows `initialPhp` plus equal monthly
 * additions to `targetPhp` in `years` at `annualReturn`. */
export function monthlyNeeded(
  targetPhp: number,
  initialPhp: number,
  years: number,
  annualReturn: number,
): number {
  const n = Math.round(years * 12);
  const r = Math.pow(1 + annualReturn, 1 / 12) - 1;
  const growth = Math.pow(1 + r, n);
  const remaining = targetPhp - initialPhp * growth;
  if (remaining <= 0) return 0;
  if (Math.abs(r) < 1e-12) return remaining / n;
  // Additions at the start of each month (you invest, then it grows).
  return (remaining * r) / ((growth - 1) * (1 + r));
}

/** What to put in so that, after buying fees, `netPhp` gets invested. */
export function withBuyFees(netPhp: number): number {
  if (netPhp <= 0) return 0;
  let gross = netPhp;
  for (let i = 0; i < 20 && gross - buyFeePhp(gross) < netPhp; i++) {
    gross = netPhp + buyFeePhp(gross);
  }
  return Math.ceil(gross);
}

export function planGoal(input: {
  bars: PlannerBar[];
  dividends: PlannerDividend[];
  ticker: string;
  targetPhp: number;
  initialPhp: number;
  years: number;
}): GoalResult | null {
  const windowYears = goalWindowYears(input.years);
  const dividendYield = trailingNetYield(input.bars, input.dividends, input.ticker);
  const { returns, from, to } = rollingAnnualReturns(input.bars, windowYears, dividendYield);
  if (returns.length < GOAL_MIN_SAMPLES || !from || !to) return null;
  const sorted = [...returns].sort((a, b) => a - b);

  const scenarios = ([
    ["weak", 0.25],
    ["typical", 0.5],
    ["strong", 0.75],
  ] as const).map(([key, p]): GoalScenario => {
    const annualReturn = percentile(sorted, p);
    const monthlyPhp = withBuyFees(
      monthlyNeeded(input.targetPhp, input.initialPhp, input.years, annualReturn),
    );
    return {
      key,
      annualReturnPct: annualReturn * 100,
      monthlyPhp,
      totalPutInPhp: input.initialPhp + monthlyPhp * Math.round(input.years * 12),
    };
  });

  return {
    windowYears,
    samples: returns.length,
    from,
    to,
    dividendYieldPct: dividendYield * 100,
    scenarios,
  };
}
