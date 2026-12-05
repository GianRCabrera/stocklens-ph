import { describe, expect, it } from "vitest";

import { buyFeePhp, sellFeePhp } from "@/lib/market/pse-fees";
import { buyCost, computePortfolio, type Buy, type PortfolioMarket } from "@/lib/portfolio/compute";

const buy = (id: string, ticker: string, date: string, shares: number, price: number): Buy => ({
  id,
  ticker,
  date,
  shares,
  price,
});

const market: PortfolioMarket = {
  asOf: "2026-12-06",
  prices: { "BDO.PS": 120, "TEL.PS": 900 },
  dividends: {
    "BDO.PS": [
      { exDate: "2026-03-12", paymentDate: "2026-03-26", amountPerShare: 1.1 },
      { exDate: "2026-09-11", paymentDate: "2026-09-25", amountPerShare: 1.1 },
      { exDate: "2026-12-20", paymentDate: "2027-01-05", amountPerShare: 1.1 },
    ],
  },
  benchmark: {
    ticker: "FMETF.PS",
    bars: [
      { tradeDate: "2026-01-05", close: 100 },
      { tradeDate: "2026-06-01", close: 100 },
      { tradeDate: "2026-12-04", close: 110 },
    ],
  },
};

describe("computePortfolio", () => {
  const buys = [
    buy("a", "BDO.PS", "2026-01-05", 100, 100),
    buy("b", "BDO.PS", "2026-06-01", 100, 110),
    buy("c", "MISSING.PS", "2026-06-01", 10, 50),
  ];
  const r = computePortfolio(buys, market);
  const bdo = r.holdings.find((h) => h.ticker === "BDO.PS")!;

  it("adds buying fees to cost and averages across buys", () => {
    expect(bdo.shares).toBe(200);
    expect(bdo.cost).toBeCloseTo(10_000 + buyFeePhp(10_000) + 11_000 + buyFeePhp(11_000), 6);
    expect(bdo.avgCostPerShare).toBeCloseTo(bdo.cost / 200, 6);
  });

  it("values holdings after selling fees and tax", () => {
    expect(bdo.value).toBe(24_000);
    expect(bdo.valueAfterSale).toBeCloseTo(24_000 - sellFeePhp(24_000), 6);
    expect(bdo.gainPhp).toBeCloseTo(bdo.valueAfterSale! - bdo.cost, 6);
  });

  it("credits dividends only to shares bought before each ex-date, net of tax", () => {
    // March: 100 shares; September: 200 shares.
    expect(bdo.dividendsEarned).toBeCloseTo((100 * 1.1 + 200 * 1.1) * 0.9, 6);
  });

  it("lists declared future dividends with the expected payout", () => {
    expect(r.upcoming).toEqual([
      {
        ticker: "BDO.PS",
        exDate: "2026-12-20",
        paymentDate: "2027-01-05",
        shares: 200,
        amountPerShare: 1.1,
        expectedNet: 200 * 1.1 * 0.9,
      },
    ]);
  });

  it("leaves unpriced holdings out of returns instead of counting them as losses", () => {
    const missing = r.holdings.find((h) => h.ticker === "MISSING.PS")!;
    expect(missing.value).toBeNull();
    expect(r.totals.missingPrices).toEqual(["MISSING.PS"]);
    expect(r.totals.cost).toBeCloseTo(bdo.cost + buyCost({ shares: 10, price: 50 }), 6);
    expect(r.totals.totalReturnPhp).toBeCloseTo(
      bdo.valueAfterSale! + bdo.dividendsEarned - bdo.cost,
      6,
    );
  });

  it("compares with the same pesos in the fund on the same days", () => {
    const onlyBdo = computePortfolio(buys.slice(0, 2), market);
    const b = onlyBdo.benchmark!;
    expect(b.ticker).toBe("FMETF.PS");
    // Both buys at 100, now 110: about +10% less fees each way.
    expect(b.totalReturnPct).toBeGreaterThan(9);
    expect(b.totalReturnPct).toBeLessThan(10);
  });

  it("drops the comparison when a buy predates the fund's history", () => {
    const r2 = computePortfolio([buy("x", "BDO.PS", "2020-01-01", 10, 100)], market);
    expect(r2.benchmark).toBeNull();
  });

  it("uses the previous close for a buy dated on a non-trading day", () => {
    const r3 = computePortfolio([buy("x", "BDO.PS", "2026-01-10", 100, 100)], market);
    expect(r3.benchmark).not.toBeNull();
  });
});

describe("validateBuy", () => {
  const today = "2026-12-06";
  const ok = { ticker: "bdo.ps", date: "2026-03-02", shares: "100", price: "120.5" };

  it("normalizes a valid buy", async () => {
    const { validateBuy } = await import("@/lib/stores/portfolio-store");
    expect(validateBuy(ok, today)).toEqual({
      ok: true,
      buy: { ticker: "BDO.PS", date: "2026-03-02", shares: 100, price: 120.5 },
    });
  });

  it.each([
    [{ ticker: "" }, "Pick a stock"],
    [{ ticker: "NOPE.PS" }, "Pick a stock"],
    [{ date: "" }, "Enter the date"],
    [{ date: "2026-12-07" }, "future"],
    [{ shares: "0" }, "whole number"],
    [{ shares: "10.5" }, "whole number"],
    [{ price: "" }, "price"],
    [{ price: "0" }, "price"],
  ])("rejects %o", async (patch, message) => {
    const { validateBuy } = await import("@/lib/stores/portfolio-store");
    const result = validateBuy({ ...ok, ...patch }, today);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(message);
  });
});
