import { pseBoardLot } from "@/lib/market/board-lot";
import {
  dividendWithholdingRate,
  buyFeePhp,
  sellFeePhp,
} from "@/lib/market/pse-fees";
import {
  addMonths,
  affordableShares,
  type PlannerBar,
  type PlannerDividend,
} from "@/lib/planner/simulate";

/** How each month's money is spent.
 *  - split: every stock gets its target share of every month's money —
 *    one buy (and at least one ₱20 minimum commission) per stock.
 *  - laggard: the whole month goes to the stock furthest below its target
 *    weight — one buy a month, and it rebalances without ever selling.
 *  - rebalance: buys like split, and once a year sells whatever has drifted
 *    more than REBALANCE_BAND_POINTS above its target, moving the money to
 *    the stocks below theirs. Selling pays fees and the 0.1% tax. */
export type MixMode = "split" | "laggard" | "rebalance";

/** Only a stock this many percentage points over its target is trimmed:
 * small drifts aren't worth a sale's ₱20+ minimum commission and tax. */
export const REBALANCE_BAND_POINTS = 5;

export type MixHoldingInput = {
  ticker: string;
  /** Target share of the portfolio, in percent; all weights sum to 100. */
  weight: number;
  bars: PlannerBar[];
  dividends: PlannerDividend[];
};

export type MixInput = {
  holdings: MixHoldingInput[];
  monthlyPhp: number;
  startDate: string;
  reinvestDividends: boolean;
};

export type MixPoint = { date: string; invested: number; value: number };

export type MixHoldingResult = {
  ticker: string;
  targetWeight: number;
  shares: number;
  value: number;
  /** Share of the invested value at the end, in percent. */
  finalWeight: number;
  buys: number;
  /** Rebalancing sales (rebalance mode only). */
  sells: number;
  feesPaid: number;
  dividendsReceived: number;
};

export type MixResult = {
  mode: MixMode;
  /** First day every stock in the mix has a price, on or after the
   * requested start. */
  startDate: string;
  endDate: string;
  months: number;
  invested: number;
  /** Uninvested cash, plus dividends kept when not reinvesting. */
  cash: number;
  value: number;
  /** If everything were sold on endDate, after selling fees and tax. */
  valueAfterSale: number;
  feesPaid: number;
  /** Fees as a share of the money put in — the cost of buying small. */
  feesPct: number;
  buys: number;
  /** Rebalancing sales, and their fees and tax (0 outside rebalance mode). */
  sells: number;
  sellCosts: number;
  /** Years in which a rebalance actually sold something. */
  rebalances: number;
  dividendsReceived: number;
  gainPct: number;
  holdings: MixHoldingResult[];
  series: MixPoint[];
};

type Book = {
  ticker: string;
  weight: number;
  closes: Map<string, number>;
  dividends: PlannerDividend[];
  divIdx: number;
  last: number;
  shares: number;
  /** split/rebalance: this stock's own cash; laggard mode: unused. */
  cash: number;
  buys: number;
  sells: number;
  sellCosts: number;
  feesPaid: number;
  dividendsReceived: number;
};

/** The trading calendar for the mix: every date any stock traded, from the
 * first date all of them have a price. Null if some stock has no data on
 * or after `startDate`. */
function calendar(holdings: MixHoldingInput[], startDate: string): string[] | null {
  let commonStart = startDate;
  for (const h of holdings) {
    const first = h.bars.filter((b) => b.tradeDate >= startDate && b.close > 0).map((b) => b.tradeDate).sort()[0];
    if (!first) return null;
    if (first > commonStart) commonStart = first;
  }
  const dates = new Set<string>();
  for (const h of holdings) for (const b of h.bars) if (b.tradeDate >= commonStart && b.close > 0) dates.add(b.tradeDate);
  return [...dates].sort();
}

function monthlyDates(days: string[]): string[] {
  const out: string[] = [];
  const start = days[0]!;
  const last = days.at(-1)!;
  let i = 0;
  for (let k = 0; ; k++) {
    const target = addMonths(start, k);
    if (target > last) break;
    while (i < days.length && days[i]! < target) i++;
    if (i >= days.length) break;
    if (out.at(-1) !== days[i]) out.push(days[i]!);
  }
  return out;
}

/** Trims every stock more than the band above its target, in whole board
 * lots, and shares the proceeds (after fees and tax) among the stocks below
 * target by how far below they are. Returns whether anything was sold. */
function rebalance(books: Book[]): boolean {
  const total = books.reduce((s, b) => s + b.shares * b.last + b.cash, 0);
  if (total <= 0) return false;
  let freed = 0;
  for (const b of books) {
    const value = b.shares * b.last;
    if ((value / total) * 100 - b.weight <= REBALANCE_BAND_POINTS) continue;
    const lot = pseBoardLot(b.last);
    const qty = Math.floor((value - (b.weight / 100) * total) / b.last / lot) * lot;
    if (qty <= 0) continue;
    const amount = qty * b.last;
    const cost = sellFeePhp(amount);
    b.shares -= qty;
    b.sells += 1;
    b.sellCosts += cost;
    freed += amount - cost;
  }
  if (freed <= 0) return false;
  const shortfall = books.map((b) => Math.max(0, (b.weight / 100) * total - b.shares * b.last - b.cash));
  const totalShortfall = shortfall.reduce((s, x) => s + x, 0);
  books.forEach((b, i) => {
    b.cash += totalShortfall > 0 ? (freed * shortfall[i]!) / totalShortfall : (freed * b.weight) / 100;
  });
  return true;
}

function buy(book: Book, available: number): number {
  const qty = affordableShares(available, book.last);
  if (qty === 0) return 0;
  const amount = qty * book.last;
  const fee = buyFeePhp(amount);
  book.shares += qty;
  book.buys += 1;
  book.feesPaid += fee;
  return amount + fee;
}

export function simulateMix(input: MixInput, mode: MixMode): MixResult | null {
  if (input.holdings.length === 0) return null;
  const days = calendar(input.holdings, input.startDate);
  if (!days || days.length === 0) return null;
  const buyDays = new Set(monthlyDates(days));

  const books: Book[] = input.holdings.map((h) => {
    const dividends = [...h.dividends].sort((a, b) => a.exDate.localeCompare(b.exDate));
    let divIdx = 0;
    while (divIdx < dividends.length && dividends[divIdx]!.exDate <= days[0]!) divIdx++;
    return {
      ticker: h.ticker,
      weight: h.weight,
      closes: new Map(h.bars.map((b) => [b.tradeDate, b.close])),
      dividends,
      divIdx,
      // Price going into the first day: the last close on or before it.
      last: [...h.bars].filter((b) => b.tradeDate <= days[0]! && b.close > 0).sort((a, b) => a.tradeDate.localeCompare(b.tradeDate)).at(-1)?.close ?? 0,
      shares: 0,
      cash: 0,
      buys: 0,
      sells: 0,
      sellCosts: 0,
      feesPaid: 0,
      dividendsReceived: 0,
    };
  });

  let pool = 0; // laggard mode's shared cash
  let kept = 0; // dividends kept as cash
  let invested = 0;
  let buyDayIndex = 0;
  let rebalances = 0;
  const series: MixPoint[] = [];
  const marketValue = () => books.reduce((s, b) => s + b.shares * b.last, 0);
  const cashTotal = () => pool + kept + books.reduce((s, b) => s + b.cash, 0);

  for (const day of days) {
    for (const b of books) {
      const close = b.closes.get(day);
      if (close && close > 0) b.last = close;
      // Dividends before buys: buying on the ex-date doesn't earn it.
      while (b.divIdx < b.dividends.length && b.dividends[b.divIdx]!.exDate <= day) {
        const net = b.shares * b.dividends[b.divIdx]!.amountPerShare * (1 - dividendWithholdingRate(b.ticker));
        b.dividendsReceived += net;
        if (!input.reinvestDividends) kept += net;
        else if (mode !== "laggard") b.cash += net;
        else pool += net;
        b.divIdx++;
      }
    }

    if (!buyDays.has(day)) continue;
    invested += input.monthlyPhp;
    // Every 12th monthly buy date: a year since the start, then each year.
    if (mode === "rebalance" && buyDayIndex > 0 && buyDayIndex % 12 === 0 && rebalance(books)) {
      rebalances++;
    }
    buyDayIndex++;

    if (mode !== "laggard") {
      for (const b of books) {
        b.cash += (input.monthlyPhp * b.weight) / 100;
        b.cash -= buy(b, b.cash);
      }
    } else {
      pool += input.monthlyPhp;
      const total = marketValue() + pool;
      // Furthest below target first; if a lot of it is too dear for the
      // cash on hand, try the next.
      const order = [...books].sort(
        (a, b) => (b.weight / 100) * total - b.shares * b.last - ((a.weight / 100) * total - a.shares * a.last),
      );
      for (const b of order) {
        const spent = buy(b, pool);
        if (spent > 0) {
          pool -= spent;
          break;
        }
      }
    }

    series.push({ date: day, invested, value: marketValue() + cashTotal() });
  }

  const endDate = days.at(-1)!;
  const market = marketValue();
  const value = market + cashTotal();
  if (series.at(-1)?.date !== endDate) series.push({ date: endDate, invested, value });
  const valueAfterSale = value - books.reduce((s, b) => s + sellFeePhp(b.shares * b.last), 0);
  const feesPaid = books.reduce((s, b) => s + b.feesPaid, 0);

  return {
    mode,
    startDate: days[0]!,
    endDate,
    months: buyDays.size,
    invested,
    cash: cashTotal(),
    value,
    valueAfterSale,
    feesPaid,
    feesPct: invested > 0 ? (feesPaid / invested) * 100 : 0,
    buys: books.reduce((s, b) => s + b.buys, 0),
    sells: books.reduce((s, b) => s + b.sells, 0),
    sellCosts: books.reduce((s, b) => s + b.sellCosts, 0),
    rebalances,
    dividendsReceived: books.reduce((s, b) => s + b.dividendsReceived, 0),
    gainPct: invested > 0 ? ((valueAfterSale - invested) / invested) * 100 : 0,
    holdings: books.map((b) => ({
      ticker: b.ticker,
      targetWeight: b.weight,
      shares: b.shares,
      value: b.shares * b.last,
      finalWeight: market > 0 ? ((b.shares * b.last) / market) * 100 : 0,
      buys: b.buys,
      sells: b.sells,
      feesPaid: b.feesPaid,
      dividendsReceived: b.dividendsReceived,
    })),
    series,
  };
}
