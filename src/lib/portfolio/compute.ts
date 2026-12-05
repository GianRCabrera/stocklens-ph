import {
  DIVIDEND_WITHHOLDING_RATE,
  buyFeePhp,
  sellFeePhp,
} from "@/lib/market/pse-fees";

/** One purchase as the user entered it. */
export type Buy = {
  id: string;
  ticker: string;
  /** Trade date, YYYY-MM-DD. */
  date: string;
  shares: number;
  /** Price paid per share, before fees. */
  price: number;
};

export type PortfolioDividend = {
  exDate: string;
  paymentDate: string | null;
  amountPerShare: number;
};

export type PortfolioMarket = {
  asOf: string;
  /** Latest close by ticker ("BDO.PS"). */
  prices: Record<string, number>;
  dividends: Record<string, PortfolioDividend[]>;
  /** Daily closes of the comparison fund, oldest first. */
  benchmark: { ticker: string; bars: { tradeDate: string; close: number }[] } | null;
};

export type Holding = {
  ticker: string;
  shares: number;
  /** What the shares cost, estimated buying fees included. */
  cost: number;
  avgCostPerShare: number;
  price: number | null;
  value: number | null;
  /** Value if sold at `price`, after selling fees and tax. */
  valueAfterSale: number | null;
  /** valueAfterSale − cost. */
  gainPhp: number | null;
  gainPct: number | null;
  /** Net of withholding tax, for shares held before each ex-date. */
  dividendsEarned: number;
  firstBuyDate: string;
};

export type UpcomingPayout = {
  ticker: string;
  exDate: string;
  paymentDate: string | null;
  shares: number;
  amountPerShare: number;
  expectedNet: number;
};

export type PortfolioResult = {
  holdings: Holding[];
  totals: {
    cost: number;
    /** Sum over holdings that have a price. */
    value: number;
    valueAfterSale: number;
    dividendsEarned: number;
    /** valueAfterSale + dividends − cost. */
    totalReturnPhp: number;
    totalReturnPct: number;
    /** Tickers left out of value because there's no current price. */
    missingPrices: string[];
  };
  /** The same pesos, on the same days, in the comparison fund. Null when
   * a buy predates its price history or no fund data is available. */
  benchmark: { ticker: string; valueAfterSale: number; totalReturnPct: number } | null;
  upcoming: UpcomingPayout[];
};

const net = (gross: number) => gross * (1 - DIVIDEND_WITHHOLDING_RATE);

export function buyCost(buy: Pick<Buy, "shares" | "price">): number {
  const amount = buy.shares * buy.price;
  return amount + buyFeePhp(amount);
}

/** Close on `date`, or the last one before it (a buy entered for a
 * holiday). Null if the date is before the series starts. */
function closeOnOrBefore(bars: { tradeDate: string; close: number }[], date: string): number | null {
  let found: number | null = null;
  for (const b of bars) {
    if (b.tradeDate > date) break;
    found = b.close;
  }
  return found;
}

export function computePortfolio(buys: Buy[], market: PortfolioMarket): PortfolioResult {
  const byTicker = new Map<string, Buy[]>();
  for (const b of buys) {
    const list = byTicker.get(b.ticker) ?? [];
    list.push(b);
    byTicker.set(b.ticker, list);
  }

  const holdings: Holding[] = [];
  const upcoming: UpcomingPayout[] = [];

  for (const [ticker, lots] of byTicker) {
    const shares = lots.reduce((s, l) => s + l.shares, 0);
    const cost = lots.reduce((s, l) => s + buyCost(l), 0);
    const price = market.prices[ticker] ?? null;
    const value = price != null ? shares * price : null;
    const valueAfterSale = value != null ? value - sellFeePhp(value) : null;

    // A lot earns a dividend if it was bought before the ex-date.
    let dividendsEarned = 0;
    for (const d of market.dividends[ticker] ?? []) {
      if (d.exDate > market.asOf) {
        const heldShares = lots.filter((l) => l.date < d.exDate).reduce((s, l) => s + l.shares, 0);
        if (heldShares > 0) {
          upcoming.push({
            ticker,
            exDate: d.exDate,
            paymentDate: d.paymentDate,
            shares: heldShares,
            amountPerShare: d.amountPerShare,
            expectedNet: net(heldShares * d.amountPerShare),
          });
        }
        continue;
      }
      for (const l of lots) {
        if (l.date < d.exDate) dividendsEarned += net(l.shares * d.amountPerShare);
      }
    }

    holdings.push({
      ticker,
      shares,
      cost,
      avgCostPerShare: cost / shares,
      price,
      value,
      valueAfterSale,
      gainPhp: valueAfterSale != null ? valueAfterSale - cost : null,
      gainPct: valueAfterSale != null ? ((valueAfterSale - cost) / cost) * 100 : null,
      dividendsEarned,
      firstBuyDate: lots.map((l) => l.date).sort()[0]!,
    });
  }

  holdings.sort((a, b) => (b.value ?? b.cost) - (a.value ?? a.cost));
  upcoming.sort((a, b) => a.exDate.localeCompare(b.exDate) || a.ticker.localeCompare(b.ticker));

  const priced = holdings.filter((h) => h.valueAfterSale != null);
  const cost = holdings.reduce((s, h) => s + h.cost, 0);
  const pricedCost = priced.reduce((s, h) => s + h.cost, 0);
  const value = priced.reduce((s, h) => s + h.value!, 0);
  const valueAfterSale = priced.reduce((s, h) => s + h.valueAfterSale!, 0);
  const dividendsEarned = holdings.reduce((s, h) => s + h.dividendsEarned, 0);
  // Returns are measured on holdings we can price, so a missing quote
  // doesn't read as a loss.
  const pricedDividends = priced.reduce((s, h) => s + h.dividendsEarned, 0);
  const totalReturnPhp = valueAfterSale + pricedDividends - pricedCost;

  return {
    holdings,
    totals: {
      cost,
      value,
      valueAfterSale,
      dividendsEarned,
      totalReturnPhp,
      totalReturnPct: pricedCost > 0 ? (totalReturnPhp / pricedCost) * 100 : 0,
      missingPrices: holdings.filter((h) => h.price == null).map((h) => h.ticker),
    },
    benchmark: benchmarkFor(buys, market),
    upcoming,
  };
}

/** Each buy's full cost (fees included) put into the fund on the same day
 * instead, paying the fund's own buying fee; fractional units so the
 * comparison isn't skewed by board lots. Valued after selling costs. */
function benchmarkFor(buys: Buy[], market: PortfolioMarket): PortfolioResult["benchmark"] {
  const bench = market.benchmark;
  if (!bench || bench.bars.length === 0 || buys.length === 0) return null;
  let units = 0;
  let cost = 0;
  for (const b of buys) {
    const close = closeOnOrBefore(bench.bars, b.date);
    if (close == null) return null;
    const money = buyCost(b);
    // Solve amount + fee(amount) ≈ money; the fee is small and nearly
    // linear, so one correction step is plenty.
    const invested = money - buyFeePhp(money - buyFeePhp(money));
    units += invested / close;
    cost += money;
  }
  const last = bench.bars.at(-1)!.close;
  const value = units * last;
  const valueAfterSale = value - sellFeePhp(value);
  return {
    ticker: bench.ticker,
    valueAfterSale,
    totalReturnPct: ((valueAfterSale - cost) / cost) * 100,
  };
}
