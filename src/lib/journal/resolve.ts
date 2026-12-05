import type { JournalEntry } from "@/lib/journal/types";

export type PricePoint = { date: string; close: number };

/**
 * Finds the price `horizonDays` *trading days* after `loggedAt` — same
 * index-offset semantics `backtestConsensusSignal`/`walkForwardBacktest`
 * already use (not calendar days). `loggedAt` itself doesn't need to land
 * on an exact trading date: the first point on or after it is treated as
 * day 0, so logging over a weekend/holiday resolves against the next
 * trading day. Returns null when there isn't enough future data yet
 * (still pending), rather than throwing.
 */
export function findResolutionPrice(
  points: PricePoint[],
  loggedAt: string,
  horizonDays: number,
): { resolvedAt: string; actualPrice: number } | null {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const startIdx = sorted.findIndex((p) => p.date >= loggedAt);
  if (startIdx === -1) return null;

  const target = sorted[startIdx + horizonDays];
  if (!target) return null;

  return { resolvedAt: target.date, actualPrice: target.close };
}

/** Day 0 of a call's horizon: the first trading date on or after
 * loggedAt (same rule findResolutionPrice uses). */
export function findDayZero(points: PricePoint[], loggedAt: string): string | null {
  let best: string | null = null;
  for (const p of points) {
    if (p.date >= loggedAt && (best == null || p.date < best)) best = p.date;
  }
  return best;
}

/** PSEi % change from the first index close on or after `fromDate` to the
 * last index close on or before `toDate`. Index and stock calendars can
 * differ by a day (data gaps), so this tolerates non-exact dates; null if
 * there's no usable window. */
export function benchmarkReturnPct(
  indexPoints: PricePoint[],
  fromDate: string,
  toDate: string,
): number | null {
  const sorted = [...indexPoints].sort((a, b) => a.date.localeCompare(b.date));
  const start = sorted.find((p) => p.date >= fromDate);
  const end = [...sorted].reverse().find((p) => p.date <= toDate);
  if (!start || !end || end.date <= start.date || !(start.close > 0)) return null;
  return ((end.close - start.close) / start.close) * 100;
}

/**
 * Resolves (or, for already-resolved calls from before benchmark scoring
 * existed, backfills) one journal entry. Pure so the store stays thin and
 * this stays testable.
 *
 * - Pending + enough data → resolved with outcome, benchmark and cost.
 * - Resolved but missing a benchmark → only benchmark/cost/entryDate are
 *   filled; the original outcome is kept exactly as first recorded.
 */
export function scoreJournalEntry(
  entry: JournalEntry,
  points: PricePoint[] | undefined,
  indexPoints: PricePoint[] | undefined,
  costPctFor: (price: number) => number,
): JournalEntry {
  const needsResolution = entry.status === "pending";
  const needsBenchmark = entry.status === "resolved" && entry.benchmarkReturnPct == null;
  if (!needsResolution && !needsBenchmark) return entry;
  if (!points) return entry;

  let next = entry;
  if (needsResolution) {
    const resolution = findResolutionPrice(points, entry.loggedAt, entry.horizonDays);
    if (!resolution) return entry;
    const actualReturnPct =
      entry.entryPrice > 0
        ? ((resolution.actualPrice - entry.entryPrice) / entry.entryPrice) * 100
        : null;
    next = {
      ...entry,
      status: "resolved",
      resolvedAt: resolution.resolvedAt,
      actualPrice: resolution.actualPrice,
      actualReturnPct,
    };
  }

  const entryDate = next.entryDate ?? findDayZero(points, next.loggedAt);
  return {
    ...next,
    entryDate,
    benchmarkReturnPct:
      indexPoints && entryDate && next.resolvedAt
        ? benchmarkReturnPct(indexPoints, entryDate, next.resolvedAt)
        : null,
    costPct:
      next.action === "buy" && next.entryPrice > 0 ? costPctFor(next.entryPrice) : null,
  };
}
