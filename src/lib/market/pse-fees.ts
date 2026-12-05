/**
 * Per-trade PSE retail fees in pesos, one side at a time — what a monthly
 * buy actually costs (the backtest's PSE_ROUND_TRIP_FEES_PCT in
 * src/lib/signal/realistic-backtest.ts is the same schedule as a
 * percentage, round trip, without the minimum commission).
 *
 *  - broker commission: 0.25% of trade value, minimum ₱20
 *  - 12% VAT on the commission
 *  - PSE transaction fee: 0.005%
 *  - SCCP (clearing) fee: 0.01%
 *  - stock transaction tax: 0.1% of the sale, sell side only
 *    (RA 12214 / CMEPA, effective July 2025)
 *
 * The ₱20 minimum matters for small buys: on a ₱5,000 purchase it's 0.4%
 * plus VAT, not 0.25%.
 */
export const COMMISSION_RATE = 0.0025;
export const MIN_COMMISSION_PHP = 20;
export const VAT_RATE = 0.12;
export const PSE_FEE_RATE = 0.00005;
export const SCCP_FEE_RATE = 0.0001;
export const STOCK_TRANSACTION_TAX_RATE = 0.001;

export function buyFeePhp(tradeValue: number): number {
  if (!(tradeValue > 0)) return 0;
  const commission = Math.max(MIN_COMMISSION_PHP, tradeValue * COMMISSION_RATE);
  return commission * (1 + VAT_RATE) + tradeValue * (PSE_FEE_RATE + SCCP_FEE_RATE);
}

export function sellFeePhp(tradeValue: number): number {
  if (!(tradeValue > 0)) return 0;
  return buyFeePhp(tradeValue) + tradeValue * STOCK_TRANSACTION_TAX_RATE;
}

/** Final withholding tax on cash dividends for resident individuals. */
export const DIVIDEND_WITHHOLDING_RATE = 0.1;
