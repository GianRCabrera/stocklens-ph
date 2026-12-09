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
