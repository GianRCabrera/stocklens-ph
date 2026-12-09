import { describe, expect, it } from "vitest";

import { buyFeePhp } from "@/lib/market/pse-fees";
import { simulateMix, type MixHoldingInput, type MixInput } from "@/lib/planner/mix-simulate";
import { addMonths } from "@/lib/planner/simulate";

/** Flat monthly bars from 2026-01-05 for `months` months. */
function bars(price: number, months: number, from = "2026-01-05") {
  return Array.from({ length: months }, (_, k) => ({ tradeDate: addMonths(from, k), close: price }));
}

const holding = (ticker: string, weight: number, price: number, months = 12): MixHoldingInput => ({
  ticker,
  weight,
  bars: bars(price, months),
  dividends: [],
});

const base = (holdings: MixHoldingInput[], monthlyPhp = 10_000): MixInput => ({
  holdings,
  monthlyPhp,
  startDate: "2026-01-01",
  reinvestDividends: true,
});

describe("simulateMix", () => {
  const input = base([holding("A.PS", 50, 10), holding("B.PS", 50, 20)]);
  const split = simulateMix(input, "split")!;
  const laggard = simulateMix(input, "laggard")!;

  it("invests the monthly amount every month in both modes", () => {
    expect(split.months).toBe(12);
    expect(split.invested).toBe(120_000);
    expect(laggard.invested).toBe(120_000);
  });

  it("buys every stock every month when splitting, once a month when topping up", () => {
    expect(split.buys).toBe(24);
    expect(laggard.buys).toBe(12);
    expect(laggard.feesPaid).toBeLessThan(split.feesPaid);
    expect(split.feesPct).toBeCloseTo((split.feesPaid / 120_000) * 100, 6);
  });

  it("charges the ₱20 minimum commission on each small split buy", () => {
    // ₱5,000 per stock per month: commission is the ₱20 minimum (+VAT).
    const perBuyMin = buyFeePhp(1);
    expect(split.feesPaid).toBeGreaterThan(24 * perBuyMin);
  });

  it("keeps the topped-up mix near its target weights", () => {
    for (const h of laggard.holdings) {
      expect(Math.abs(h.finalWeight - h.targetWeight)).toBeLessThan(5);
    }
  });

  it("puts each month into the stock furthest below target", () => {
    const r = simulateMix(base([holding("A.PS", 70, 10), holding("B.PS", 30, 10)]), "laggard")!;
    // Month 1: both empty, A is further below target. Month 2: A at ~₱10k
    // vs a ~₱14k target, B at 0 vs ~₱6k — A still lags more.
    const a = r.holdings.find((h) => h.ticker === "A.PS")!;
    const b = r.holdings.find((h) => h.ticker === "B.PS")!;
    expect(a.buys + b.buys).toBe(12);
    expect(a.buys).toBeGreaterThan(b.buys);
    expect(a.finalWeight).toBeCloseTo(70, -1);
  });

  it("starts when every stock in the mix has a price", () => {
    const late: MixHoldingInput = {
      ticker: "LATE.PS",
      weight: 50,
      bars: bars(10, 6, "2026-07-05"),
      dividends: [],
    };
    const r = simulateMix(base([holding("A.PS", 50, 10), late]), "split")!;
    expect(r.startDate).toBe("2026-07-05");
    expect(r.months).toBe(6);
  });

  it("returns null when a stock has no data from the start date", () => {
    const empty: MixHoldingInput = { ticker: "X.PS", weight: 50, bars: [], dividends: [] };
    expect(simulateMix(base([holding("A.PS", 50, 10), empty]), "split")).toBeNull();
  });

  it("credits dividends net of tax, before that day's buys", () => {
    const payer: MixHoldingInput = {
      ...holding("A.PS", 50, 10),
      dividends: [{ exDate: "2026-02-05", amountPerShare: 1 }],
    };
    const r = simulateMix(base([payer, holding("B.PS", 50, 20)]), "split")!;
    const a = r.holdings.find((h) => h.ticker === "A.PS")!;
    // January's ₱5,000 bought 400 shares of A (₱4,000 + fees; a 5th lot
    // wouldn't fit), so February's ex-date pays 400 × ₱1 × 0.9.
    expect(a.dividendsReceived).toBeCloseTo(360, 6);
    expect(r.dividendsReceived).toBeCloseTo(360, 6);
  });

  it("values everything after selling costs", () => {
    expect(split.valueAfterSale).toBeLessThan(split.value);
    expect(split.gainPct).toBeCloseTo(((split.valueAfterSale - 120_000) / 120_000) * 100, 6);
  });
});

describe("simulateMix rebalance", () => {
  /** A doubles over the first year, then stays flat; B stays flat. */
  function drifting(months: number): MixInput {
    const aBars = Array.from({ length: months }, (_, k) => ({
      tradeDate: addMonths("2026-01-05", k),
      close: k < 12 ? 10 * Math.pow(2, k / 11) : 20,
    }));
    return base([
      { ticker: "A.PS", weight: 50, bars: aBars, dividends: [] },
      holding("B.PS", 50, 10, months),
    ]);
  }

  it("buys like split until a year has passed", () => {
    const input = drifting(12);
    const split = simulateMix(input, "split")!;
    const reb = simulateMix(input, "rebalance")!;
    expect(reb.sells).toBe(0);
    expect(reb.rebalances).toBe(0);
    expect(reb.valueAfterSale).toBeCloseTo(split.valueAfterSale, 6);
  });

  it("sells the overweight stock after a year and pays selling costs", () => {
    const input = drifting(24);
    const split = simulateMix(input, "split")!;
    const reb = simulateMix(input, "rebalance")!;
    expect(reb.rebalances).toBe(1);
    const a = reb.holdings.find((h) => h.ticker === "A.PS")!;
    expect(a.sells).toBe(1);
    expect(reb.sellCosts).toBeGreaterThan(0);
    // Closer to 50/50 than never selling.
    const drift = (r: typeof reb) => Math.abs(r.holdings[0]!.finalWeight - 50);
    expect(drift(reb)).toBeLessThan(drift(split));
    // Money is conserved: nothing invested is lost except the costs.
    expect(reb.invested).toBe(split.invested);
  });

  it("leaves a mix within the band alone", () => {
    const reb = simulateMix(base([holding("A.PS", 50, 10, 30), holding("B.PS", 50, 20, 30)]), "rebalance")!;
    expect(reb.sells).toBe(0);
    expect(reb.sellCosts).toBe(0);
  });
});
