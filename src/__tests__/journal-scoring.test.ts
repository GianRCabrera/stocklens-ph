import { describe, expect, it } from "vitest";

import {
  benchmarkReturnPct,
  findDayZero,
  scoreJournalEntry,
  type PricePoint,
} from "@/lib/journal/resolve";
import {
  journalNetStats,
  leanDownSummary,
  netReturnPct,
  stockVsBenchmarkPct,
} from "@/lib/journal/stats";
import type { JournalEntry } from "@/lib/journal/types";
import { manilaToday } from "@/lib/dates/manila";
import { migrateJournalState } from "@/lib/stores/journal-store";

function entry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: "1",
    ticker: "BDO.PS",
    companyName: "BDO Unibank",
    loggedAt: "2026-01-04", // a Sunday: day 0 is Monday the 5th
    action: "buy",
    confidence: 30,
    horizonDays: 2,
    entryPrice: 100,
    stopLoss: null,
    target: null,
    rationale: "test",
    status: "pending",
    resolvedAt: null,
    actualPrice: null,
    actualReturnPct: null,
    entryDate: null,
    benchmarkReturnPct: null,
    costPct: null,
    ...overrides,
  };
}

const stock: PricePoint[] = [
  { date: "2026-01-05", close: 100 },
  { date: "2026-01-06", close: 104 },
  { date: "2026-01-07", close: 110 },
];
const psei: PricePoint[] = [
  { date: "2026-01-05", close: 6000 },
  { date: "2026-01-06", close: 6030 },
  { date: "2026-01-07", close: 6120 },
];
const cost = () => 0.8;

describe("findDayZero", () => {
  it("is the first trading date on or after loggedAt", () => {
    expect(findDayZero(stock, "2026-01-04")).toBe("2026-01-05");
    expect(findDayZero(stock, "2026-01-06")).toBe("2026-01-06");
    expect(findDayZero(stock, "2026-02-01")).toBeNull();
  });
});

describe("benchmarkReturnPct", () => {
  it("measures the index over the same window", () => {
    expect(benchmarkReturnPct(psei, "2026-01-05", "2026-01-07")).toBeCloseTo(2);
  });

  it("tolerates an index missing the exact end date", () => {
    const gappy = psei.filter((p) => p.date !== "2026-01-07");
    expect(benchmarkReturnPct(gappy, "2026-01-05", "2026-01-07")).toBeCloseTo(0.5);
  });

  it("is null without a real window", () => {
    expect(benchmarkReturnPct(psei, "2026-01-07", "2026-01-07")).toBeNull();
    expect(benchmarkReturnPct([], "2026-01-05", "2026-01-07")).toBeNull();
  });
});

describe("scoreJournalEntry", () => {
  it("resolves a pending lean-up call with outcome, benchmark and cost", () => {
    const e = scoreJournalEntry(entry(), stock, psei, cost);
    expect(e.status).toBe("resolved");
    expect(e.resolvedAt).toBe("2026-01-07");
    expect(e.actualReturnPct).toBeCloseTo(10);
    expect(e.entryDate).toBe("2026-01-05");
    expect(e.benchmarkReturnPct).toBeCloseTo(2);
    expect(e.costPct).toBe(0.8);
  });

  it("leaves a call pending until the horizon has passed", () => {
    const e = scoreJournalEntry(entry({ horizonDays: 5 }), stock, psei, cost);
    expect(e.status).toBe("pending");
    expect(e.benchmarkReturnPct).toBeNull();
  });

  it("backfills an already-resolved call without touching its recorded outcome", () => {
    const old = entry({
      status: "resolved",
      resolvedAt: "2026-01-07",
      actualPrice: 111,
      actualReturnPct: 11,
    });
    const e = scoreJournalEntry(old, stock, psei, cost);
    expect(e.actualPrice).toBe(111);
    expect(e.actualReturnPct).toBe(11);
    expect(e.benchmarkReturnPct).toBeCloseTo(2);
    expect(e.costPct).toBe(0.8);
  });

  it("only charges costs on lean-up calls", () => {
    expect(scoreJournalEntry(entry({ action: "avoid" }), stock, psei, cost).costPct).toBeNull();
    expect(scoreJournalEntry(entry({ action: "hold" }), stock, psei, cost).costPct).toBeNull();
  });

  it("never divides by a zero entry price", () => {
    const e = scoreJournalEntry(entry({ entryPrice: 0 }), stock, psei, cost);
    expect(e.status).toBe("resolved");
    expect(e.actualReturnPct).toBeNull();
    expect(e.costPct).toBeNull();
  });

  it("still resolves when the PSEi couldn't be fetched", () => {
    const e = scoreJournalEntry(entry(), stock, undefined, cost);
    expect(e.status).toBe("resolved");
    expect(e.benchmarkReturnPct).toBeNull();
  });

  it("is a no-op without the stock's prices", () => {
    const e = entry();
    expect(scoreJournalEntry(e, undefined, psei, cost)).toBe(e);
  });
});

describe("journal net stats", () => {
  const resolved = (o: Partial<JournalEntry>) =>
    entry({ status: "resolved", resolvedAt: "2026-01-07", ...o });

  it("nets costs and compares lean-up calls to the PSEi", () => {
    const s = journalNetStats([
      resolved({ actualReturnPct: 3, costPct: 1, benchmarkReturnPct: 1 }),
      resolved({ actualReturnPct: -1, costPct: 1, benchmarkReturnPct: 0 }),
      resolved({ action: "avoid", actualReturnPct: 50, benchmarkReturnPct: 0 }),
      entry({ actualReturnPct: 99, costPct: 1 }), // pending
    ]);
    expect(s.count).toBe(2);
    expect(s.netAvgPct).toBeCloseTo(0);
    expect(s.excessVsBenchmarkPct).toBeCloseTo(-0.5);
  });

  it("scores lean-down calls by stock vs PSEi", () => {
    const calls = [
      resolved({ action: "avoid", actualReturnPct: -3, benchmarkReturnPct: 1 }),
      resolved({ action: "avoid", actualReturnPct: 2, benchmarkReturnPct: 0 }),
    ];
    expect(stockVsBenchmarkPct(calls[0]!)).toBe(-4);
    expect(leanDownSummary(calls)).toEqual({ count: 2, avgVsBenchmarkPct: -1 });
  });

  it("net return needs a cost", () => {
    expect(netReturnPct(resolved({ actualReturnPct: 2, costPct: 0.7 }))).toBeCloseTo(1.3);
    expect(netReturnPct(resolved({ actualReturnPct: 2, costPct: null }))).toBeNull();
  });
});

describe("journal store helpers", () => {
  it("dates calls in Manila time, not UTC", () => {
    // 23:30 UTC on Jan 4 is 07:30 on Jan 5 in Manila.
    expect(manilaToday(new Date("2026-01-04T23:30:00Z"))).toBe("2026-01-05");
  });

  it("migrates v1 entries by adding the new fields as null", () => {
    const v1 = {
      entries: [{ id: "a", status: "resolved", actualReturnPct: 2 }],
    };
    const migrated = migrateJournalState(v1, 1) as { entries: Partial<JournalEntry>[] };
    expect(migrated.entries[0]).toMatchObject({
      id: "a",
      actualReturnPct: 2,
      entryDate: null,
      benchmarkReturnPct: null,
      costPct: null,
    });
    expect(migrateJournalState(migrated, 2)).toBe(migrated);
  });
});
