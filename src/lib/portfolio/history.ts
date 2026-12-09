import { buyFeePhp, dividendWithholdingRate, sellFeePhp } from "@/lib/market/pse-fees";
import {
  buyCost,
  sellProceeds,
  type PortfolioDividend,
  type Transaction,
} from "@/lib/portfolio/compute";

/**
 * The portfolio week by week, rebuilt from the trades:
 * - netInvested: money put into buys (fees included) minus what sales
 *   brought back — what you have in, net;
 * - value: what the shares held were worth that day, plus dividends
 *   received so far (after tax), so a gap above netInvested is gain;
 * - benchmark: the same cash flows in and out of the comparison fund.
 */

export type HistoryBar = { tradeDate: string; close: number };

export type HistoryPoint = {
  date: string;
  netInvested: number;
  value: number;
  benchmark: number | null;
};

/** Last bar of each calendar week (Mon–Sun), plus the very last bar. */
export function weeklyBars<T extends { tradeDate: string }>(bars: T[]): T[] {
  const out: T[] = [];
  let lastWeek: number | null = null;
  for (const bar of bars) {
    const t = Date.parse(`${bar.tradeDate}T00:00:00Z`);
    // Days since an epoch Monday (1970-01-05), floored to whole weeks.
    const week = Math.floor((t / 86_400_000 - 4) / 7);
    if (week === lastWeek) out[out.length - 1] = bar;
    else out.push(bar);
    lastWeek = week;
  }
  return out;
}

/** Close on or before `date` in ascending bars, by binary search. */
function closeOn(bars: HistoryBar[], date: string): number | null {
  let lo = 0;
  let hi = bars.length - 1;
  let found: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.tradeDate <= date) {
      found = bars[mid]!.close;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

function sortedTrades(txns: Transaction[]): Transaction[] {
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

export function portfolioHistory(input: {
  txns: Transaction[];
  /** Closes per ticker, ascending (weekly is enough). */
  closes: Record<string, HistoryBar[]>;
  dividends: Record<string, PortfolioDividend[]>;
  /** The comparison fund's closes, ascending; drives the dates. */
  benchmark: HistoryBar[] | null;
  asOf: string;
}): HistoryPoint[] {
  const trades = sortedTrades(input.txns);
  if (trades.length === 0) return [];
  const first = trades[0]!.date;

  // Dates: weekly from the first trade, ending today.
  const calendarBars = input.benchmark?.length
    ? input.benchmark
    : Object.values(input.closes).flat().sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  const dates = weeklyBars(calendarBars.filter((b) => b.tradeDate >= first && b.tradeDate <= input.asOf)).map(
    (b) => b.tradeDate,
  );
  if (dates.length === 0 || dates.at(-1)! < input.asOf) dates.push(input.asOf);
  if (dates[0] !== first) dates.unshift(first);

  // Each dividend as dated cash: shares held going into the ex-date, net
  // of tax.
  const divCash = Object.entries(input.dividends)
    .flatMap(([ticker, list]) =>
      list.map((d) => {
        const qty = trades.reduce(
          (s, t) => (t.ticker === ticker && t.date < d.exDate ? s + (t.side === "buy" ? t.shares : -t.shares) : s),
          0,
        );
        return { exDate: d.exDate, cash: qty > 0 ? qty * d.amountPerShare * (1 - dividendWithholdingRate(ticker)) : 0 };
      }),
    )
    .filter((d) => d.cash > 0 && d.exDate <= input.asOf)
    .sort((a, b) => a.exDate.localeCompare(b.exDate));
  let di = 0;
  let dividendsSoFar = 0;

  const shares = new Map<string, number>();
  /** The last price paid or received per ticker: the value of a stock with
   * no close yet (or no price history at all). */
  const lastTradePrice = new Map<string, number>();
  let ti = 0;
  let netInvested = 0;
  let units = 0;
  let benchOk = input.benchmark != null && input.benchmark.length > 0;
  const out: HistoryPoint[] = [];

  for (const date of dates) {
    while (ti < trades.length && trades[ti]!.date <= date) {
      const t = trades[ti++]!;
      const held = shares.get(t.ticker) ?? 0;
      lastTradePrice.set(t.ticker, t.price);
      const benchClose = benchOk ? closeOn(input.benchmark!, t.date) : null;
      if (benchOk && benchClose == null) benchOk = false;
      if (t.side === "buy") {
        const money = buyCost(t);
        netInvested += money;
        shares.set(t.ticker, held + t.shares);
        // Same approach as the summary's comparison: spend the same money.
        if (benchClose) units += (money - buyFeePhp(money - buyFeePhp(money))) / benchClose;
      } else {
        const proceeds = sellProceeds(t);
        netInvested -= proceeds;
        shares.set(t.ticker, held - t.shares);
        if (benchClose) units -= (proceeds + sellFeePhp(proceeds + sellFeePhp(proceeds))) / benchClose;
      }
    }

    let value = 0;
    for (const [ticker, qty] of shares) {
      if (qty <= 0) continue;
      const close = closeOn(input.closes[ticker] ?? [], date) ?? lastTradePrice.get(ticker) ?? 0;
      value += qty * close;
    }
    // Dividends earned by this date (counted at the ex-date).
    while (di < divCash.length && divCash[di]!.exDate <= date) dividendsSoFar += divCash[di++]!.cash;
    value += dividendsSoFar;

    const benchClose = benchOk ? closeOn(input.benchmark!, date) : null;
    out.push({
      date,
      netInvested,
      value,
      benchmark: benchClose != null ? units * benchClose : null,
    });
  }
  return out;
}
