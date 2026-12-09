import { describe, expect, it } from "vitest";

import {
  annualIncomeFor,
  buildIncomeRows,
  upcomingDividends,
  type CompanyInfo,
  type DividendEventInput,
} from "@/lib/dividends/income";
import { buyFeePhp } from "@/lib/market/pse-fees";

const company = (symbol: string): CompanyInfo | null =>
  symbol === "UNKNOWN"
    ? null
    : { ticker: `${symbol}.PS`, path: symbol.toLowerCase(), name: `${symbol} Corp`, sector: "Financials" };

const div = (symbol: string, exDate: string, amountPerShare: number): DividendEventInput => ({
  symbol,
  exDate,
  paymentDate: null,
  amountPerShare,
});

const base = {
  asOf: "2026-12-06",
  prices: new Map([
    ["AAA", 100],
    ["BBB", 10],
    ["UNKNOWN", 5],
  ]),
  pricesYearAgo: new Map([["AAA", 80]]),
  medianValues: new Map([["AAA", 50_000_000]]),
  company,
};

describe("buildIncomeRows", () => {
  const rows = buildIncomeRows({
    ...base,
    dividends: [
      div("AAA", "2026-03-01", 2),
      div("AAA", "2026-09-01", 3),
      div("AAA", "2025-12-01", 50), // more than 12 months back
      div("AAA", "2027-01-15", 3), // declared, not yet ex
      div("BBB", "2026-06-01", 1),
      div("UNKNOWN", "2026-06-01", 1),
      div("NOPRICE", "2026-06-01", 1),
    ],
  });

  it("sums the past 12 months and ranks by after-tax yield", () => {
    expect(rows.map((r) => r.symbol)).toEqual(["BBB", "AAA"]);
    const aaa = rows.find((r) => r.symbol === "AAA")!;
    expect(aaa.ttmPerShare).toBe(5);
    expect(aaa.payments).toBe(2);
    expect(aaa.grossYieldPct).toBeCloseTo(5);
    expect(aaa.netYieldPct).toBeCloseTo(4.5);
  });

  it("reports the next declared ex-date and the last past one", () => {
    const aaa = rows.find((r) => r.symbol === "AAA")!;
    expect(aaa.lastExDate).toBe("2026-09-01");
    expect(aaa.nextExDate).toBe("2027-01-15");
  });

  it("adds the year's price change and total return with net dividends", () => {
    const aaa = rows.find((r) => r.symbol === "AAA")!;
    expect(aaa.priceChange1yPct).toBeCloseTo(25);
    // (100 + 4.5) / 80 - 1
    expect(aaa.totalReturn1yPct).toBeCloseTo(30.625);
    expect(aaa.medianValuePhp).toBe(50_000_000);

    const bbb = rows.find((r) => r.symbol === "BBB")!;
    expect(bbb.priceChange1yPct).toBeNull();
    expect(bbb.totalReturn1yPct).toBeNull();
    expect(bbb.medianValuePhp).toBeNull();
  });

  it("skips stocks with no price or no company record", () => {
    expect(rows.some((r) => r.symbol === "UNKNOWN" || r.symbol === "NOPRICE")).toBe(false);
  });
});

describe("upcomingDividends", () => {
  it("lists ex-dates after today within the window, soonest first", () => {
    const up = upcomingDividends(
      {
        ...base,
        dividends: [
          div("AAA", "2026-12-06", 1), // today: already ex
          div("BBB", "2027-01-20", 0.5),
          div("AAA", "2026-12-20", 2),
          div("AAA", "2027-03-01", 2), // beyond 60 days
        ],
      },
      60,
    );
    expect(up.map((u) => `${u.symbol} ${u.exDate}`)).toEqual([
      "AAA 2026-12-20",
      "BBB 2027-01-20",
    ]);
    expect(up[0]!.netPerShare).toBeCloseTo(1.8);
    expect(up[0]!.netYieldPct).toBeCloseTo(1.8);
  });
});

describe("annualIncomeFor", () => {
  it("buys whole board lots after fees and pays out net of tax", () => {
    // ₱100 stock → lots of 10. ₱10,000 buys 90 shares once fees are in.
    const { shares, netIncomePhp } = annualIncomeFor(10_000, { symbol: "BDO", price: 100, ttmPerShare: 5 });
    expect(shares).toBe(90);
    expect(90 * 100 + buyFeePhp(9_000)).toBeLessThanOrEqual(10_000);
    expect(netIncomePhp).toBeCloseTo(90 * 5 * 0.9);
  });

  it("takes Canada's 25% from Sun Life and Manulife instead of 10%", () => {
    const { shares, netIncomePhp } = annualIncomeFor(10_000, { symbol: "SLF", price: 100, ttmPerShare: 5 });
    expect(netIncomePhp).toBeCloseTo(shares * 5 * 0.75);
  });

  it("returns nothing when the amount can't buy one board lot", () => {
    expect(annualIncomeFor(5_000, { symbol: "BDO", price: 1_200, ttmPerShare: 100 }).shares).toBe(0);
  });
});
