import {
  COMMISSION_RATE,
  MIN_COMMISSION_PHP,
  STOCK_TRANSACTION_TAX_RATE,
  VAT_RATE,
  buyFeePhp,
} from "@/lib/market/pse-fees";
import type { PortfolioResult, Transaction } from "@/lib/portfolio/compute";

/** Below this trade value the ₱20 minimum commission applies instead of
 * 0.25% (₱20 ÷ 0.25% = ₱8,000). */
export const MIN_COMMISSION_BREAKEVEN_PHP = MIN_COMMISSION_PHP / COMMISSION_RATE;

export type CostBreakdown = {
  trades: number;
  /** Commission with VAT, PSE and clearing fees, both sides. */
  feesPaid: number;
  /** The 0.1% stock transaction tax on sells. */
  salesTaxPaid: number;
  /** feesPaid + salesTaxPaid. */
  paid: number;
  /** What selling the priced holdings today would cost. */
  exitCost: number;
  /** Trades small enough that the ₱20 minimum commission applied. */
  smallTrades: number;
  /** What the minimum cost beyond a plain 0.25% (VAT included). */
  minimumExtra: number;
  /** The portfolio's total return as computed (after every cost). */
  returnAfterCosts: number;
  /** The same return had trading been free. */
  returnBeforeCosts: number;
  /** paid + exitCost over the money put into buys. */
  costPctOfInvested: number;
};

/** What trading has cost, against what the portfolio returned. Fees
 * count every trade; the before/after comparison uses the same stocks as
 * the total return (those with a current price), so the two line up. */
export function costBreakdown(txns: Transaction[], result: PortfolioResult): CostBreakdown {
  const excluded = new Set(result.totals.missingPrices);
  let feesPaid = 0;
  let salesTaxPaid = 0;
  let smallTrades = 0;
  let minimumExtra = 0;
  let coveredPaid = 0;
  let coveredInvested = 0;

  for (const t of txns) {
    const value = t.shares * t.price;
    const fee = buyFeePhp(value); // same schedule on either side
    const tax = t.side === "sell" ? value * STOCK_TRANSACTION_TAX_RATE : 0;
    feesPaid += fee;
    salesTaxPaid += tax;
    if (value * COMMISSION_RATE < MIN_COMMISSION_PHP) {
      smallTrades++;
      minimumExtra += (MIN_COMMISSION_PHP - value * COMMISSION_RATE) * (1 + VAT_RATE);
    }
    if (!excluded.has(t.ticker)) {
      coveredPaid += fee + tax;
      if (t.side === "buy") coveredInvested += value + fee;
    }
  }

  const exitCost = result.totals.value - result.totals.valueAfterSale;
  return {
    trades: txns.length,
    feesPaid,
    salesTaxPaid,
    paid: feesPaid + salesTaxPaid,
    exitCost,
    smallTrades,
    minimumExtra,
    returnAfterCosts: result.totals.totalReturnPhp,
    returnBeforeCosts: result.totals.totalReturnPhp + coveredPaid + exitCost,
    costPctOfInvested: coveredInvested > 0 ? ((coveredPaid + exitCost) / coveredInvested) * 100 : 0,
  };
}
