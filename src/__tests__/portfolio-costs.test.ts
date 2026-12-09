import { describe, expect, it } from "vitest";

import { computePortfolio, type PortfolioMarket, type Transaction } from "@/lib/portfolio/compute";
import { MIN_COMMISSION_BREAKEVEN_PHP, costBreakdown } from "@/lib/portfolio/costs";

const market = (prices: Record<string, number>): PortfolioMarket => ({
  asOf: "2026-12-09",
  prices,
  dividends: {},
  benchmark: null,
});

const txns: Transaction[] = [
  { id: "1", side: "buy", ticker: "BDO.PS", date: "2026-01-05", shares: 100, price: 120 },
  { id: "2", side: "sell", ticker: "BDO.PS", date: "2026-02-02", shares: 40, price: 130 },
];

describe("costBreakdown", () => {
  it("adds up fees, sales tax and the cost of selling now", () => {
    const result = computePortfolio(txns, market({ "BDO.PS": 140 }));
    const c = costBreakdown(txns, result);
    // Buy ₱12,000: ₱30 commission × 1.12 + ₱1.80 PSE/SCCP = ₱35.40.
    // Sell ₱5,200: ₱20 minimum × 1.12 + ₱0.78 = ₱23.18, plus ₱5.20 tax.
    expect(c.feesPaid).toBeCloseTo(35.4 + 23.18, 6);
    expect(c.salesTaxPaid).toBeCloseTo(5.2, 6);
    // Selling 60 × ₱140 = ₱8,400: ₱21 × 1.12 + ₱1.26 + ₱8.40 tax.
    expect(c.exitCost).toBeCloseTo(23.52 + 1.26 + 8.4, 6);
    expect(c.trades).toBe(2);
  });

  it("gives the return trading would have made for free", () => {
    const result = computePortfolio(txns, market({ "BDO.PS": 140 }));
    const c = costBreakdown(txns, result);
    // Gross: sold 40 for ₱5,200 (cost ₱4,800) + 60 worth ₱8,400 (cost ₱7,200).
    expect(c.returnBeforeCosts).toBeCloseTo(400 + 1200, 6);
    expect(c.returnBeforeCosts - c.returnAfterCosts).toBeCloseTo(c.paid + c.exitCost, 6);
    expect(c.costPctOfInvested).toBeCloseTo(((c.paid + c.exitCost) / 12_035.4) * 100, 6);
  });

  it("counts trades under ₱8,000 and what the ₱20 minimum added", () => {
    expect(MIN_COMMISSION_BREAKEVEN_PHP).toBe(8_000);
    const result = computePortfolio(txns, market({ "BDO.PS": 140 }));
    const c = costBreakdown(txns, result);
    expect(c.smallTrades).toBe(1);
    expect(c.minimumExtra).toBeCloseTo((20 - 13) * 1.12, 6); // 0.25% of ₱5,200 is ₱13
  });

  it("counts fees without prices, but keeps unpriced stocks out of the return", () => {
    const result = computePortfolio(txns, market({}));
    const c = costBreakdown(txns, result);
    expect(c.trades).toBe(2);
    expect(c.paid).toBeCloseTo(35.4 + 23.18 + 5.2, 6);
    expect(c.exitCost).toBe(0);
    expect(c.returnBeforeCosts).toBe(c.returnAfterCosts);
    expect(c.costPctOfInvested).toBe(0);
  });
});
