/**
 * "Would this have actually made money?" layer on top of the consensus
 * signal backtest (backtest.ts). The plain backtest compares gross 7-day
 * returns against a do-nothing average; that overstates any edge because:
 *
 *  - every trade pays broker/exchange fees and tax (~0.69% round trip),
 *  - every trade crosses the bid-ask spread, which on low-priced PSE stocks
 *    is a large fraction of the price (a ₱0.01 tick on a ₱0.50 stock is 2%),
 *  - illiquid stocks look great on closing prices you couldn't actually
 *    trade at, and
 *  - the honest alternative isn't "doing nothing" but holding the index.
 *
 * Only BUY is evaluated: retail PSE accounts can't practically short, so
 * AVOID is a "stay out" call, not a trade.
 */

/** Philippine retail round-trip fees, in percent of trade value:
 *  - broker commission 0.25% per side + 12% VAT on it  → 0.56%
 *  - PSE transaction fee 0.005% per side                → 0.01%
 *  - SCCP fee 0.01% per side                            → 0.02%
 *  - stock transaction tax on the sell side             → 0.10%
 *    (cut from 0.6% by RA 12214 / CMEPA, effective July 2025)
 * Excludes the per-trade ₱20 minimum commission, which only matters for
 * trades under ~₱8,000. */
export const PSE_ROUND_TRIP_FEES_PCT = 0.69;

/** PSE price fluctuation (tick) table: the minimum price step at each
 * price level. */
const PSE_TICK_TABLE: { below: number; tick: number }[] = [
  { below: 0.01, tick: 0.0001 },
  { below: 0.25, tick: 0.001 },
  { below: 0.5, tick: 0.005 },
  { below: 10, tick: 0.01 },
  { below: 20, tick: 0.02 },
  { below: 100, tick: 0.05 },
  { below: 200, tick: 0.1 },
  { below: 500, tick: 0.2 },
  { below: 1000, tick: 0.5 },
  { below: 2000, tick: 1 },
  { below: 5000, tick: 2 },
];

export function pseTickSize(price: number): number {
  for (const row of PSE_TICK_TABLE) {
    if (price < row.below) return row.tick;
  }
  return 5;
}

/** Round-trip cost of one trade at `price`: fees plus one full tick of
 * spread (buy at the ask, sell at the bid). One tick is the *narrowest*
 * spread possible, so this is a lower bound — thin stocks are often
 * several ticks wide. */
export function estimateRoundTripCostPct(
  price: number,
  feesPct: number = PSE_ROUND_TRIP_FEES_PCT,
): number {
  if (!(price > 0)) return feesPct;
  return feesPct + (pseTickSize(price) / price) * 100;
}

export type RealisticTrade = {
  date: string;
  confidence: number;
  grossReturnPct: number;
  costPct: number;
  /** Benchmark (PSEi) return over the same window; null if unavailable. */
  benchmarkReturnPct: number | null;
  /** Median daily peso value traded over the prior window (point-in-time). */
  medianDailyValuePhp: number;
};

export type NetStats = {
  count: number;
  grossAvgPct: number | null;
  netAvgPct: number | null;
  netMedianPct: number | null;
  /** Share of trades that made money after costs. */
  netWinRatePct: number | null;
  /** Net average minus the PSEi's average over the same windows. */
  excessVsBenchmarkPct: number | null;
  /** Net average with the best 5% of trades removed — shows whether a
   * positive average is carried by a handful of outliers. */
  netAvgExTop5Pct: number | null;
};

function average(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function summarizeNet(trades: RealisticTrade[]): NetStats {
  const net = trades.map((t) => t.grossReturnPct - t.costPct);
  const withBench = trades.filter((t) => t.benchmarkReturnPct != null);
  const netAvgBench = average(withBench.map((t) => t.grossReturnPct - t.costPct));
  const benchAvg = average(withBench.map((t) => t.benchmarkReturnPct!));
  const sortedNet = [...net].sort((a, b) => a - b);
  const keep = sortedNet.length - Math.floor(sortedNet.length * 0.05);

  return {
    count: trades.length,
    grossAvgPct: average(trades.map((t) => t.grossReturnPct)),
    netAvgPct: average(net),
    netMedianPct: median(net),
    netWinRatePct: net.length ? (100 * net.filter((n) => n > 0).length) / net.length : null,
    excessVsBenchmarkPct:
      netAvgBench != null && benchAvg != null ? netAvgBench - benchAvg : null,
    netAvgExTop5Pct: average(sortedNet.slice(0, keep)),
  };
}

/** Median of close × volume over the `window` bars ending at `endIndex`
 * (inclusive) — only data available on the signal date, so the liquidity
 * filter doesn't peek ahead. */
export function trailingMedianValue(
  bars: { close: number; volume: number | null }[],
  endIndex: number,
  window = 60,
): number {
  const slice = bars.slice(Math.max(0, endIndex + 1 - window), endIndex + 1);
  return median(slice.map((b) => b.close * (b.volume ?? 0))) ?? 0;
}

/** Forward return from the close on `date` to the close `horizonDays`
 * trading days later, using a date-sorted series. Null if the date isn't
 * in the series or the window runs past its end. */
export function forwardReturnFrom(
  closesByDate: { dates: string[]; closes: number[]; indexByDate: Map<string, number> },
  date: string,
  horizonDays: number,
): number | null {
  const i = closesByDate.indexByDate.get(date);
  if (i == null || i + horizonDays >= closesByDate.closes.length) return null;
  const start = closesByDate.closes[i]!;
  if (!(start > 0)) return null;
  return ((closesByDate.closes[i + horizonDays]! - start) / start) * 100;
}

export function indexCloses(bars: { tradeDate: string; close: number }[]) {
  const sorted = [...bars].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  const dates = sorted.map((b) => b.tradeDate);
  return {
    dates,
    closes: sorted.map((b) => Number(b.close)),
    indexByDate: new Map(dates.map((d, i) => [d, i])),
  };
}

/** Turns a symbol's backtest trials into net-of-cost BUY trades: cost from
 * the entry-day close, liquidity from the trailing window ending that day,
 * and the PSEi's return over the same window. Shared by the batch script
 * and the in-app reality check so both measure the same thing. */
export function buyTradesFromTrials(
  bars: { tradeDate: string; close: number; volume: number | null }[],
  trials: { date: string; action: string; confidence: number; forwardReturnPct: number }[],
  benchmark: ReturnType<typeof indexCloses>,
  horizonDays: number,
  feesPct: number = PSE_ROUND_TRIP_FEES_PCT,
): RealisticTrade[] {
  const sorted = [...bars].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  const indexByDate = new Map(sorted.map((b, i) => [b.tradeDate, i]));
  const trades: RealisticTrade[] = [];
  for (const t of trials) {
    if (t.action !== "buy") continue;
    const i = indexByDate.get(t.date);
    if (i == null) continue;
    trades.push({
      date: t.date,
      confidence: t.confidence,
      grossReturnPct: t.forwardReturnPct,
      costPct: estimateRoundTripCostPct(Number(sorted[i]!.close), feesPct),
      benchmarkReturnPct: forwardReturnFrom(benchmark, t.date, horizonDays),
      medianDailyValuePhp: trailingMedianValue(sorted, i),
    });
  }
  return trades;
}

export const DEFAULT_MIN_LIQUID_VALUE_PHP = 10_000_000;

export const CONFIDENCE_BUCKETS = [
  { label: "< 15%", lo: 0, hi: 15 },
  { label: "15-33%", lo: 15, hi: 34 },
  { label: "34% (fallback)", lo: 34, hi: 35 },
  { label: ">= 35%", lo: 35, hi: 101 },
] as const;

export type RealityReport = {
  all: NetStats;
  liquid: NetStats;
  firstHalf: NetStats & { from: string; to: string };
  secondHalf: NetStats & { from: string; to: string };
  byConfidence: (NetStats & { label: string })[];
  verdict: string;
};

/** The full "realistic BUY trading" breakdown: all trades, liquid trades,
 * liquid trades split into two halves of the period, liquid trades by
 * confidence bucket, and the verdict. */
export function buildRealityReport(
  trades: RealisticTrade[],
  minValuePhp: number = DEFAULT_MIN_LIQUID_VALUE_PHP,
): RealityReport {
  const liquid = trades.filter((t) => t.medianDailyValuePhp >= minValuePhp);
  const dates = [...new Set(liquid.map((t) => t.date))].sort();
  const mid = dates[Math.floor(dates.length / 2)] ?? "";
  const first = liquid.filter((t) => t.date < mid);
  const second = liquid.filter((t) => t.date >= mid);
  const liquidStats = summarizeNet(liquid);
  const firstStats = summarizeNet(first);
  const secondStats = summarizeNet(second);

  return {
    all: summarizeNet(trades),
    liquid: liquidStats,
    firstHalf: { ...firstStats, from: dates[0] ?? "", to: mid },
    secondHalf: { ...secondStats, from: mid, to: dates.at(-1) ?? "" },
    byConfidence: CONFIDENCE_BUCKETS.map((b) => ({
      label: b.label,
      ...summarizeNet(liquid.filter((t) => t.confidence >= b.lo && t.confidence < b.hi)),
    })),
    verdict: verdict(liquidStats, firstStats, secondStats),
  };
}

/** A plain-language verdict so the report can't be misread as "beat
 * baseline = profitable". Requires the liquid, net-of-cost result to beat
 * the index on average AND have a positive median, in both halves of the
 * period. */
export function verdict(liquid: NetStats, firstHalf: NetStats, secondHalf: NetStats): string {
  const ok = (s: NetStats) =>
    s.count >= 30 &&
    (s.excessVsBenchmarkPct ?? -1) > 0 &&
    (s.netMedianPct ?? -1) > 0;
  if (liquid.count < 30) return "INCONCLUSIVE: too few liquid BUY trades to judge.";
  if (ok(liquid) && ok(firstHalf) && ok(secondHalf)) {
    return "EDGE: liquid BUYs beat the PSEi after costs, with a positive median, in both halves of the period. Paper-trade it before trusting it.";
  }
  if (ok(liquid)) {
    return "INCONSISTENT: liquid BUYs beat the PSEi after costs overall, but not in both halves of the period.";
  }
  return "NO EDGE: after costs, liquid BUYs did not beat holding the PSEi (or the typical trade lost money).";
}
