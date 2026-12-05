import { describe, expect, it } from "vitest";

import {
  PSE_ROUND_TRIP_FEES_PCT,
  buildRealityReport,
  buyTradesFromTrials,
  estimateRoundTripCostPct,
  forwardReturnFrom,
  indexCloses,
  pseTickSize,
  summarizeNet,
  trailingMedianValue,
  verdict,
  type NetStats,
  type RealisticTrade,
} from "@/lib/signal/realistic-backtest";

function trade(overrides: Partial<RealisticTrade> = {}): RealisticTrade {
  return {
    date: "2026-01-05",
    confidence: 20,
    grossReturnPct: 0,
    costPct: 1,
    benchmarkReturnPct: 0,
    medianDailyValuePhp: 50_000_000,
    ...overrides,
  };
}

describe("pseTickSize", () => {
  it.each([
    [0.005, 0.0001],
    [0.1, 0.001],
    [0.3, 0.005],
    [0.5, 0.01],
    [9.99, 0.01],
    [10, 0.02],
    [49.95, 0.05],
    [150, 0.1],
    [300, 0.2],
    [999.5, 0.5],
    [1500, 1],
    [4000, 2],
    [6000, 5],
  ])("price %s → tick %s", (price, tick) => {
    expect(pseTickSize(price)).toBe(tick);
  });
});

describe("estimateRoundTripCostPct", () => {
  it("adds one tick of spread to the fees", () => {
    // ₱0.50 stock: a ₱0.01 tick is 2% of the price.
    expect(estimateRoundTripCostPct(0.5)).toBeCloseTo(PSE_ROUND_TRIP_FEES_PCT + 2);
    // ₱100 stock: ₱0.10 tick is 0.1%.
    expect(estimateRoundTripCostPct(100, 0.7)).toBeCloseTo(0.8);
  });

  it("falls back to fees alone for a missing price", () => {
    expect(estimateRoundTripCostPct(0, 0.7)).toBe(0.7);
  });
});

describe("summarizeNet", () => {
  it("nets costs out and compares to the benchmark", () => {
    const s = summarizeNet([
      trade({ grossReturnPct: 3, costPct: 1, benchmarkReturnPct: 1 }),
      trade({ grossReturnPct: -1, costPct: 1, benchmarkReturnPct: 0 }),
    ]);
    expect(s.count).toBe(2);
    expect(s.grossAvgPct).toBeCloseTo(1);
    expect(s.netAvgPct).toBeCloseTo(0);
    expect(s.netMedianPct).toBeCloseTo(0);
    expect(s.netWinRatePct).toBeCloseTo(50);
    expect(s.excessVsBenchmarkPct).toBeCloseTo(-0.5);
  });

  it("shows when the average is carried by outliers", () => {
    const trades = [
      ...Array.from({ length: 19 }, () => trade({ grossReturnPct: 0, costPct: 1 })),
      trade({ grossReturnPct: 60, costPct: 1 }),
    ];
    const s = summarizeNet(trades);
    expect(s.netAvgPct).toBeCloseTo(2);
    expect(s.netAvgExTop5Pct).toBeCloseTo(-1);
  });

  it("ignores trades with no benchmark in the excess calculation", () => {
    const s = summarizeNet([
      trade({ grossReturnPct: 5, costPct: 0, benchmarkReturnPct: 2 }),
      trade({ grossReturnPct: -50, costPct: 0, benchmarkReturnPct: null }),
    ]);
    expect(s.excessVsBenchmarkPct).toBeCloseTo(3);
  });

  it("handles no trades", () => {
    const s = summarizeNet([]);
    expect(s.count).toBe(0);
    expect(s.netAvgPct).toBeNull();
    expect(s.excessVsBenchmarkPct).toBeNull();
  });
});

describe("trailingMedianValue", () => {
  it("only uses bars up to the signal date", () => {
    const bars = [
      { close: 10, volume: 100 }, // 1,000
      { close: 10, volume: 200 }, // 2,000
      { close: 10, volume: 300 }, // 3,000
      { close: 10, volume: 1_000_000 }, // future, must be ignored
    ];
    expect(trailingMedianValue(bars, 2)).toBe(2000);
    expect(trailingMedianValue(bars, 2, 2)).toBe(2500);
  });

  it("treats missing volume as zero", () => {
    expect(trailingMedianValue([{ close: 10, volume: null }], 0)).toBe(0);
  });
});

describe("forwardReturnFrom", () => {
  const series = indexCloses([
    { tradeDate: "2026-01-03", close: 110 },
    { tradeDate: "2026-01-01", close: 100 },
    { tradeDate: "2026-01-02", close: 105 },
  ]);

  it("measures from the date's close to N trading days later", () => {
    expect(forwardReturnFrom(series, "2026-01-01", 2)).toBeCloseTo(10);
  });

  it("returns null past the end or for an unknown date", () => {
    expect(forwardReturnFrom(series, "2026-01-02", 2)).toBeNull();
    expect(forwardReturnFrom(series, "2026-02-01", 1)).toBeNull();
  });
});

describe("buyTradesFromTrials", () => {
  const bars = [
    { tradeDate: "2026-01-02", close: 100, volume: 200_000 },
    { tradeDate: "2026-01-01", close: 100, volume: 100_000 },
    { tradeDate: "2026-01-03", close: 110, volume: 300_000 },
  ];
  const psei = indexCloses([
    { tradeDate: "2026-01-01", close: 6000 },
    { tradeDate: "2026-01-02", close: 6060 },
    { tradeDate: "2026-01-03", close: 6120 },
  ]);

  it("keeps only BUY trials and prices costs, liquidity and benchmark per trade", () => {
    const trades = buyTradesFromTrials(
      bars,
      [
        { date: "2026-01-01", action: "buy", confidence: 20, forwardReturnPct: 10 },
        { date: "2026-01-02", action: "hold", confidence: 5, forwardReturnPct: 1 },
        { date: "2025-12-31", action: "buy", confidence: 20, forwardReturnPct: 3 },
      ],
      psei,
      2,
      0.7,
    );
    expect(trades).toHaveLength(1);
    const [t] = trades;
    expect(t!.grossReturnPct).toBe(10);
    // ₱100 close → ₱0.10 tick = 0.1% spread on top of 0.7% fees.
    expect(t!.costPct).toBeCloseTo(0.8);
    expect(t!.benchmarkReturnPct).toBeCloseTo(2);
    // Only the first (sorted) bar is known on the signal date.
    expect(t!.medianDailyValuePhp).toBe(10_000_000);
  });
});

describe("buildRealityReport", () => {
  it("filters to liquid trades, splits halves and buckets by confidence", () => {
    const trades = [
      trade({ date: "2026-01-01", confidence: 10, grossReturnPct: 2 }),
      trade({ date: "2026-01-02", confidence: 20, grossReturnPct: 2 }),
      trade({ date: "2026-01-03", confidence: 34, grossReturnPct: 2 }),
      trade({ date: "2026-01-04", confidence: 50, grossReturnPct: 2 }),
      trade({ date: "2026-01-05", grossReturnPct: 50, medianDailyValuePhp: 1_000 }),
    ];
    const r = buildRealityReport(trades, 10_000_000);
    expect(r.all.count).toBe(5);
    expect(r.liquid.count).toBe(4);
    expect(r.firstHalf.count + r.secondHalf.count).toBe(4);
    expect(r.firstHalf.from).toBe("2026-01-01");
    expect(r.secondHalf.to).toBe("2026-01-04");
    expect(r.byConfidence.map((b) => b.count)).toEqual([1, 1, 1, 1]);
    expect(r.verdict).toMatch(/^INCONCLUSIVE/);
  });
});

describe("verdict", () => {
  const stats = (o: Partial<NetStats>): NetStats => ({
    count: 100,
    grossAvgPct: 1,
    netAvgPct: 0.5,
    netMedianPct: 0.2,
    netWinRatePct: 55,
    excessVsBenchmarkPct: 0.3,
    netAvgExTop5Pct: 0.1,
    ...o,
  });

  it("calls an edge only when it holds in both halves", () => {
    expect(verdict(stats({}), stats({}), stats({}))).toMatch(/^EDGE/);
    expect(verdict(stats({}), stats({}), stats({ excessVsBenchmarkPct: -0.1 }))).toMatch(
      /^INCONSISTENT/,
    );
  });

  it("says no edge when the typical liquid trade loses", () => {
    expect(verdict(stats({ netMedianPct: -0.1 }), stats({}), stats({}))).toMatch(/^NO EDGE/);
  });

  it("is inconclusive on tiny samples", () => {
    expect(verdict(stats({ count: 5 }), stats({}), stats({}))).toMatch(/^INCONCLUSIVE/);
  });
});
