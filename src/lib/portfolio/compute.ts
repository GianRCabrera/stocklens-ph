import {
  dividendWithholdingRate,
  buyFeePhp,
  sellFeePhp,
} from "@/lib/market/pse-fees";

export type Side = "buy" | "sell";

/** One trade as the user entered it. */
export type Transaction = {
  id: string;
  side: Side;
  ticker: string;
  /** Trade date, YYYY-MM-DD. */
  date: string;
  shares: number;
  /** Price per share, before fees. */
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
  /** Average-cost basis of the shares still held, buying fees included. */
  cost: number;
  avgCostPerShare: number;
  price: number | null;
  value: number | null;
  /** Value if sold at `price`, after selling fees and tax. */
  valueAfterSale: number | null;
  /** valueAfterSale − cost: the gain not yet taken. */
  gainPhp: number | null;
  gainPct: number | null;
  /** Net of withholding tax, for shares held before each ex-date —
   * including shares since sold. */
  dividendsEarned: number;
  firstBuyDate: string;
};

/** A sell, with its gain against the average cost at the time. */
export type RealizedSale = {
  id: string;
  ticker: string;
  date: string;
  shares: number;
  /** What the sale brought in after selling fees and tax. */
  proceeds: number;
  /** Average cost of the shares sold, buying fees included. */
  costBasis: number;
  gainPhp: number;
  gainPct: number;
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
  /** Positions still open, largest first. */
  holdings: Holding[];
  /** Every sell, newest first. */
  sales: RealizedSale[];
  totals: {
    /** Everything ever spent on buys, fees included. */
    invested: number;
    /** Cost basis of the shares still held. */
    openCost: number;
    /** Open positions that have a price. */
    value: number;
    valueAfterSale: number;
    unrealizedPhp: number;
    realizedPhp: number;
    dividendsEarned: number;
    /** Unrealized + realized + dividends. */
    totalReturnPhp: number;
    /** totalReturnPhp over the money invested in what it covers. */
    totalReturnPct: number;
    /** Open positions left out of value because there's no current price. */
    missingPrices: string[];
  };
  /** The same money in and out, on the same days, through the comparison
   * fund. Null when a trade predates its price history or there's no fund
   * data. */
  benchmark: { ticker: string; valueAfterSale: number; totalReturnPct: number } | null;
  upcoming: UpcomingPayout[];
};

const net = (gross: number, ticker: string) => gross * (1 - dividendWithholdingRate(ticker));

/** What a buy costs, estimated buying fees included. */
export function buyCost(t: Pick<Transaction, "shares" | "price">): number {
  const amount = t.shares * t.price;
  return amount + buyFeePhp(amount);
}

/** What a sell brings in, after selling fees and the transaction tax. */
export function sellProceeds(t: Pick<Transaction, "shares" | "price">): number {
  const amount = t.shares * t.price;
  return amount - sellFeePhp(amount);
}

/** Trades in the order they happened: by date, buys before sells on the
 * same day (so a same-day round trip works), then as entered. */
function chronological(txns: Transaction[]): Transaction[] {
  return txns
    .map((t, i) => ({ t, i }))
    .sort(
      (a, b) =>
        a.t.date.localeCompare(b.t.date) ||
        (a.t.side === b.t.side ? 0 : a.t.side === "buy" ? -1 : 1) ||
        a.i - b.i,
    )
    .map(({ t }) => t);
}

/** Null if every sell is covered by shares bought before it; otherwise a
 * message naming the first one that isn't. Used before adding a sell,
 * removing a buy, or importing a backup. */
export function checkTransactions(txns: Transaction[]): string | null {
  const held = new Map<string, number>();
  for (const t of chronological(txns)) {
    const now = (held.get(t.ticker) ?? 0) + (t.side === "buy" ? t.shares : -t.shares);
    if (now < 0) {
      const symbol = t.ticker.replace(/\.PS$/, "");
      return `On ${t.date} you'd be selling ${t.shares.toLocaleString()} ${symbol} but only hold ${(now + t.shares).toLocaleString()}.`;
    }
    held.set(t.ticker, now);
  }
  return null;
}

/** Shares of one ticker held going into `date` (trades before it). */
function sharesHeldBefore(txns: Transaction[], date: string): number {
  return txns.reduce(
    (s, t) => (t.date < date ? s + (t.side === "buy" ? t.shares : -t.shares) : s),
    0,
  );
}

function closeOnOrBefore(bars: { tradeDate: string; close: number }[], date: string): number | null {
  let found: number | null = null;
  for (const b of bars) {
    if (b.tradeDate > date) break;
    found = b.close;
  }
  return found;
}

export function computePortfolio(txns: Transaction[], market: PortfolioMarket): PortfolioResult {
  const byTicker = new Map<string, Transaction[]>();
  for (const t of chronological(txns)) {
    const list = byTicker.get(t.ticker) ?? [];
    list.push(t);
    byTicker.set(t.ticker, list);
  }

  const holdings: Holding[] = [];
  const sales: RealizedSale[] = [];
  const upcoming: UpcomingPayout[] = [];
  let invested = 0;
  let investedCovered = 0;
  let realizedPhp = 0;
  let dividendsEarned = 0;
  let dividendsCovered = 0;
  const missingPrices: string[] = [];

  for (const [ticker, list] of byTicker) {
    // Average cost: buys raise the pooled cost, sells take out their share.
    let shares = 0;
    let cost = 0;
    let tickerInvested = 0;
    for (const t of list) {
      if (t.side === "buy") {
        const c = buyCost(t);
        shares += t.shares;
        cost += c;
        tickerInvested += c;
        continue;
      }
      const costBasis = shares > 0 ? (cost / shares) * t.shares : 0;
      const proceeds = sellProceeds(t);
      cost -= costBasis;
      shares -= t.shares;
      sales.push({
        id: t.id,
        ticker,
        date: t.date,
        shares: t.shares,
        proceeds,
        costBasis,
        gainPhp: proceeds - costBasis,
        gainPct: costBasis > 0 ? ((proceeds - costBasis) / costBasis) * 100 : 0,
      });
      realizedPhp += proceeds - costBasis;
    }
    if (shares === 0) cost = 0; // clear rounding dust on a closed position

    let tickerDividends = 0;
    for (const d of market.dividends[ticker] ?? []) {
      const held = sharesHeldBefore(list, d.exDate);
      if (held <= 0) continue;
      if (d.exDate > market.asOf) {
        upcoming.push({
          ticker,
          exDate: d.exDate,
          paymentDate: d.paymentDate,
          shares: held,
          amountPerShare: d.amountPerShare,
          expectedNet: net(held * d.amountPerShare, ticker),
        });
      } else {
        tickerDividends += net(held * d.amountPerShare, ticker);
      }
    }

    invested += tickerInvested;
    dividendsEarned += tickerDividends;
    const price = market.prices[ticker] ?? null;
    const unpricedOpen = shares > 0 && price == null;
    if (unpricedOpen) {
      missingPrices.push(ticker);
    } else {
      investedCovered += tickerInvested;
      dividendsCovered += tickerDividends;
    }

    if (shares > 0) {
      const value = price != null ? shares * price : null;
      const valueAfterSale = value != null ? value - sellFeePhp(value) : null;
      holdings.push({
        ticker,
        shares,
        cost,
        avgCostPerShare: cost / shares,
        price,
        value,
        valueAfterSale,
        gainPhp: valueAfterSale != null ? valueAfterSale - cost : null,
        gainPct: valueAfterSale != null && cost > 0 ? ((valueAfterSale - cost) / cost) * 100 : null,
        dividendsEarned: tickerDividends,
        firstBuyDate: list.find((t) => t.side === "buy")!.date,
      });
    }
  }

  holdings.sort((a, b) => (b.value ?? b.cost) - (a.value ?? a.cost));
  sales.sort((a, b) => b.date.localeCompare(a.date));
  upcoming.sort((a, b) => a.exDate.localeCompare(b.exDate) || a.ticker.localeCompare(b.ticker));

  const priced = holdings.filter((h) => h.valueAfterSale != null);
  const value = priced.reduce((s, h) => s + h.value!, 0);
  const valueAfterSale = priced.reduce((s, h) => s + h.valueAfterSale!, 0);
  const unrealizedPhp = priced.reduce((s, h) => s + h.gainPhp!, 0);
  // Returns cover what we can price: realized sales of a still-unpriced
  // ticker are left out too, so a missing quote never reads as a loss.
  const realizedCovered = sales
    .filter((s) => !missingPrices.includes(s.ticker))
    .reduce((sum, s) => sum + s.gainPhp, 0);
  const totalReturnPhp = unrealizedPhp + realizedCovered + dividendsCovered;

  return {
    holdings,
    sales,
    totals: {
      invested,
      openCost: holdings.reduce((s, h) => s + h.cost, 0),
      value,
      valueAfterSale,
      unrealizedPhp,
      realizedPhp,
      dividendsEarned,
      totalReturnPhp,
      totalReturnPct: investedCovered > 0 ? (totalReturnPhp / investedCovered) * 100 : 0,
      missingPrices,
    },
    benchmark: benchmarkFor(txns, market),
    upcoming,
  };
}

/** Mirrors your cash flows through the fund: each buy's full cost goes in
 * on its day (paying the fund's own buying fee), each sell's proceeds come
 * out on its day. Fractional units, so board lots don't skew it. If your
 * sells take out more than the fund position holds, units go negative —
 * the same cash flows measured against the fund, which keeps the
 * comparison fair when a stock has beaten it. */
function benchmarkFor(txns: Transaction[], market: PortfolioMarket): PortfolioResult["benchmark"] {
  const bench = market.benchmark;
  if (!bench || bench.bars.length === 0 || txns.length === 0) return null;
  let units = 0;
  let deposited = 0;
  let withdrawn = 0;
  for (const t of chronological(txns)) {
    const close = closeOnOrBefore(bench.bars, t.date);
    if (close == null) return null;
    if (t.side === "buy") {
      const money = buyCost(t);
      // amount + fee(amount) ≈ money; one correction step is plenty.
      const amount = money - buyFeePhp(money - buyFeePhp(money));
      units += amount / close;
      deposited += money;
    } else {
      const proceeds = sellProceeds(t);
      // Sell enough units that, after the fund's selling costs, the same
      // proceeds come out.
      const gross = proceeds + sellFeePhp(proceeds + sellFeePhp(proceeds));
      units -= gross / close;
      withdrawn += proceeds;
    }
  }
  const value = units * bench.bars.at(-1)!.close;
  const valueAfterSale = value > 0 ? value - sellFeePhp(value) : value;
  return {
    ticker: bench.ticker,
    valueAfterSale,
    totalReturnPct: deposited > 0 ? ((valueAfterSale + withdrawn - deposited) / deposited) * 100 : 0,
  };
}
