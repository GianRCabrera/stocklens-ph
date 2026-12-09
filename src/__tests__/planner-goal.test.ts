import { describe, expect, it } from "vitest";

import { buyFeePhp } from "@/lib/market/pse-fees";
import {
  goalWindowYears,
  monthlyNeeded,
  percentile,
  planGoal,
  rollingAnnualReturns,
  trailingNetYield,
  withBuyFees,
} from "@/lib/planner/goal";

/** Daily bars (calendar days, for simplicity) growing at `annual` a year. */
function bars(start: string, days: number, annual: number) {
  const t0 = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => ({
    tradeDate: new Date(t0 + i * 86_400_000).toISOString().slice(0, 10),
    close: 100 * Math.pow(1 + annual, i / 365.25),
  }));
}

describe("monthlyNeeded", () => {
  it("is target ÷ months with no growth", () => {
    expect(monthlyNeeded(120_000, 0, 10, 0)).toBeCloseTo(1_000, 6);
  });

  it("matches the future value of monthly additions", () => {
    const pmt = monthlyNeeded(1_000_000, 50_000, 10, 0.06);
    const r = Math.pow(1.06, 1 / 12) - 1;
    let value = 50_000;
    for (let m = 0; m < 120; m++) value = (value + pmt) * (1 + r);
    expect(value).toBeCloseTo(1_000_000, 0);
  });

  it("needs more when returns are negative, and nothing if the start is enough", () => {
    expect(monthlyNeeded(120_000, 0, 10, -0.05)).toBeGreaterThan(1_000);
    expect(monthlyNeeded(100_000, 100_000, 5, 0.02)).toBe(0);
  });
});

describe("withBuyFees", () => {
  it("adds enough that the fee still leaves the net amount", () => {
    const gross = withBuyFees(5_000);
    expect(gross - buyFeePhp(gross)).toBeGreaterThanOrEqual(5_000);
    expect(gross - 1 - buyFeePhp(gross - 1)).toBeLessThan(5_000);
    expect(withBuyFees(0)).toBe(0);
  });
});

describe("rolling returns", () => {
  it("annualizes each stretch and adds the dividend yield", () => {
    const { returns, from } = rollingAnnualReturns(bars("2021-01-01", 1500, 0.08), 3, 0.02);
    expect(from).toBe("2021-01-01");
    expect(returns.length).toBeGreaterThan(300);
    for (const r of returns) expect(r).toBeCloseTo(0.1, 2);
  });

  it("takes percentiles with interpolation", () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([1, 2, 3, 4], 0.25)).toBeCloseTo(1.75);
  });

  it("caps the stretch at 3 years", () => {
    expect(goalWindowYears(1)).toBe(1);
    expect(goalWindowYears(2.5)).toBe(2);
    expect(goalWindowYears(20)).toBe(3);
  });

  it("uses the past year's dividends after tax for the yield", () => {
    const b = bars("2025-01-01", 400, 0);
    const divs = [
      { exDate: "2025-01-02", amountPerShare: 99 }, // over a year before the last bar
      { exDate: "2025-06-01", amountPerShare: 2 },
      { exDate: "2025-12-01", amountPerShare: 2 },
    ];
    expect(trailingNetYield(b, divs, "BDO.PS")).toBeCloseTo(0.036, 6); // 4 × 0.9 / 100
    expect(trailingNetYield(b, divs, "SLF.PS")).toBeCloseTo(0.03, 6); // 4 × 0.75 / 100
  });
});

describe("planGoal", () => {
  it("orders scenarios weak → strong, with weaker years needing more a month", () => {
    // Up 20% a year for 2.5 years, then down 10% a year: a spread of returns.
    const up = bars("2021-01-01", 900, 0.2);
    const last = up.at(-1)!.close;
    const down = bars("2023-06-20", 900, -0.1).map((b) => ({ ...b, close: (b.close / 100) * last }));
    const result = planGoal({
      bars: [...up, ...down.slice(1)],
      dividends: [],
      ticker: "FMETF.PS",
      targetPhp: 1_000_000,
      initialPhp: 0,
      years: 10,
    })!;
    expect(result.windowYears).toBe(3);
    const [weak, typical, strong] = result.scenarios;
    expect(weak!.annualReturnPct).toBeLessThan(typical!.annualReturnPct);
    expect(typical!.annualReturnPct).toBeLessThan(strong!.annualReturnPct);
    expect(weak!.monthlyPhp).toBeGreaterThan(typical!.monthlyPhp);
    expect(typical!.monthlyPhp).toBeGreaterThan(strong!.monthlyPhp);
    expect(strong!.totalPutInPhp).toBe(strong!.monthlyPhp * 120);
  });

  it("returns null without enough history", () => {
    expect(
      planGoal({
        bars: bars("2025-01-01", 400, 0.05),
        dividends: [],
        ticker: "BDO.PS",
        targetPhp: 100_000,
        initialPhp: 0,
        years: 3,
      }),
    ).toBeNull();
  });
});
