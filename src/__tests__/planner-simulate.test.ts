import { describe, expect, it } from "vitest";

import { pseBoardLot } from "@/lib/market/board-lot";
import { buyFeePhp, sellFeePhp } from "@/lib/market/pse-fees";
import {
  addMonths,
  affordableShares,
  simulateCostAveraging,
  simulateLumpSum,
  type PlanInput,
} from "@/lib/planner/simulate";

describe("PSE fees", () => {
  it("applies the ₱20 minimum commission on small buys", () => {
    // ₱20 commission + 12% VAT + 0.015% PSE/SCCP on ₱5,000.
    expect(buyFeePhp(5_000)).toBeCloseTo(22.4 + 0.75);
  });

  it("uses 0.25% commission above the minimum", () => {
    expect(buyFeePhp(100_000)).toBeCloseTo(280 + 15);
  });

  it("adds the 0.1% transaction tax when selling", () => {
    expect(sellFeePhp(100_000)).toBeCloseTo(295 + 100);
  });

  it("charges nothing for no trade", () => {
    expect(buyFeePhp(0)).toBe(0);
    expect(sellFeePhp(0)).toBe(0);
  });
});

describe("pseBoardLot", () => {
  it.each([
    [0.005, 1_000_000],
    [0.01, 100_000],
    [0.3, 10_000],
    [4.99, 1_000],
    [5, 100],
    [49.95, 100],
    [50, 10],
    [999.5, 10],
    [1000, 5],
  ])("price %s → lot %s", (price, lot) => {
    expect(pseBoardLot(price)).toBe(lot);
  });
});

describe("addMonths", () => {
  it("clamps to the end of shorter months", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
  });

  it("rolls over years", () => {
    expect(addMonths("2025-11-15", 3)).toBe("2026-02-15");
  });
});

describe("affordableShares", () => {
  it("buys whole board lots only, leaving room for fees", () => {
    // ₱100 stock: lot of 10 = ₱1,000. Five lots = ₱5,000 + fees > ₱5,000.
    expect(affordableShares(5_000, 100)).toBe(40);
    expect(affordableShares(999, 100)).toBe(0);
  });
});

const bars = [
  { tradeDate: "2026-01-05", close: 100 },
  { tradeDate: "2026-02-05", close: 100 },
  { tradeDate: "2026-03-05", close: 110 },
];
const base: PlanInput = {
  bars,
  dividends: [],
  monthlyPhp: 5_000,
  startDate: "2026-01-05",
  reinvestDividends: true,
};

describe("simulateCostAveraging", () => {
  it("buys monthly in board lots and carries leftover cash forward", () => {
    const r = simulateCostAveraging(base)!;
    expect(r.months).toBe(3);
    expect(r.invested).toBe(15_000);
    // 40 + 50 + 50 shares (leftover cash lets month 2 buy a 5th lot).
    expect(r.shares).toBe(140);
    // Fees: ₱4,000 buy → 22.40 + 0.60; ₱5,000 → 22.40 + 0.75; ₱5,500 → 22.40 + 0.825.
    expect(r.feesPaid).toBeCloseTo(23.0 + 23.15 + 23.225, 2);
    expect(r.cash).toBeCloseTo(15_000 - 14_500 - r.feesPaid, 6);
    expect(r.cash).toBeCloseTo(430.625, 2);
    expect(r.value).toBeCloseTo(140 * 110 + 430.625, 2);
    expect(r.valueAfterSale).toBeCloseTo(r.value - sellFeePhp(140 * 110), 6);
    expect(r.series.map((p) => p.invested)).toEqual([5_000, 10_000, 15_000]);
  });

  it("starts on the first trading day when the start date is before the data", () => {
    const r = simulateCostAveraging({ ...base, startDate: "2025-12-01" })!;
    expect(r.startDate).toBe("2026-01-05");
  });

  it("credits dividends net of 10% withholding to shares held before the ex-date", () => {
    const dividends = [{ exDate: "2026-02-05", amountPerShare: 1 }];
    const reinvested = simulateCostAveraging({ ...base, dividends })!;
    // 40 shares held going into Feb 5 → ₱40 gross, ₱36 net.
    expect(reinvested.dividendsReceived).toBeCloseTo(36);

    const kept = simulateCostAveraging({ ...base, dividends, reinvestDividends: false })!;
    expect(kept.dividendsReceived).toBeCloseTo(36);
    // Reinvesting or not, the ₱36 is accounted for somewhere in the value.
    expect(kept.value).toBeGreaterThan(simulateCostAveraging(base)!.value);
  });

  it("ignores dividends with ex-dates before the plan starts", () => {
    const r = simulateCostAveraging({
      ...base,
      dividends: [{ exDate: "2025-12-01", amountPerShare: 5 }],
    })!;
    expect(r.dividendsReceived).toBe(0);
  });

  it("returns null with no price data from the start date", () => {
    expect(simulateCostAveraging({ ...base, startDate: "2027-01-01" })).toBeNull();
  });
});

describe("simulateLumpSum", () => {
  it("invests the same total on day one under the same rules", () => {
    const r = simulateLumpSum(base, 15_000)!;
    expect(r.invested).toBe(15_000);
    // 15 lots + fees > ₱15,000, so 14 lots = 140 shares.
    expect(r.shares).toBe(140);
    expect(r.cash).toBeCloseTo(15_000 - 14_000 - (39.2 + 2.1), 2);
    expect(r.value).toBeCloseTo(140 * 110 + r.cash, 6);
  });
});
