import { aggregateTrials, type SignalBacktestTrial } from "@/lib/signal/backtest";
import type { JournalEntry } from "@/lib/journal/types";
import {
  summarizeNet,
  type NetStats,
  type RealisticTrade,
} from "@/lib/signal/realistic-backtest";

/**
 * Maps resolved journal entries into the same trial shape the backtest
 * uses, so the journal's live hit-rate/avg-return numbers are computed by
 * the exact same (already tested) math as the historical backtest —
 * directly comparable, not a second implementation that could drift.
 */
export function resolvedEntriesToTrials(entries: JournalEntry[]): SignalBacktestTrial[] {
  return entries
    .filter(
      (e): e is JournalEntry & { actualReturnPct: number } =>
        e.status === "resolved" && e.actualReturnPct != null,
    )
    .map((e) => ({
      date: e.loggedAt,
      action: e.action,
      confidence: e.confidence,
      forwardReturnPct: e.actualReturnPct,
    }));
}

export function journalStats(entries: JournalEntry[]) {
  return aggregateTrials(resolvedEntriesToTrials(entries));
}

/** Your resolved "models lean up" calls, net of costs and vs the PSEi over
 * the same windows — the same summarizeNet the market-wide reality check
 * uses, so your record and the backtest are directly comparable. */
export function journalNetStats(entries: JournalEntry[]): NetStats {
  const trades: RealisticTrade[] = entries
    .filter(
      (e) =>
        e.status === "resolved" &&
        e.action === "buy" &&
        e.actualReturnPct != null &&
        e.costPct != null,
    )
    .map((e) => ({
      date: e.loggedAt,
      confidence: e.confidence,
      grossReturnPct: e.actualReturnPct!,
      costPct: e.costPct!,
      benchmarkReturnPct: e.benchmarkReturnPct,
      medianDailyValuePhp: 0,
    }));
  return summarizeNet(trades);
}

/** For "models lean down" calls, staying out is the action — so the useful
 * number is how the stock did vs the PSEi (negative = staying out helped). */
export function stockVsBenchmarkPct(entry: JournalEntry): number | null {
  if (entry.actualReturnPct == null || entry.benchmarkReturnPct == null) return null;
  return entry.actualReturnPct - entry.benchmarkReturnPct;
}

export function netReturnPct(entry: JournalEntry): number | null {
  if (entry.actualReturnPct == null || entry.costPct == null) return null;
  return entry.actualReturnPct - entry.costPct;
}

export function leanDownSummary(entries: JournalEntry[]): {
  count: number;
  avgVsBenchmarkPct: number | null;
} {
  const diffs = entries
    .filter((e) => e.status === "resolved" && e.action === "avoid")
    .map(stockVsBenchmarkPct)
    .filter((d): d is number => d != null);
  return {
    count: diffs.length,
    avgVsBenchmarkPct: diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : null,
  };
}
