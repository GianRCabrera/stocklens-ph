import { pseBoardLot } from "@/lib/market/board-lot";
import {
  DIVIDEND_WITHHOLDING_RATE,
  buyFeePhp,
  sellFeePhp,
} from "@/lib/market/pse-fees";

export type PlannerBar = { tradeDate: string; close: number };
export type PlannerDividend = { exDate: string; amountPerShare: number };

export type PlanPoint = {
  date: string;
  /** Money put in so far. */
  invested: number;
  /** Shares at that day's close + uninvested cash + dividends kept as cash. */
  value: number;
};

export type PlanResult = {
  /** First trading day on or after the requested start. */
  startDate: string;
  endDate: string;
  months: number;
  invested: number;
  shares: number;
  /** Uninvested cash: leftover below one board lot, plus dividends when
   * not reinvesting. */
  cash: number;
  value: number;
  /** Value if you sold everything on endDate, after sell-side fees and tax. */
  valueAfterSale: number;
  feesPaid: number;
  /** Net of withholding tax (10%; more for foreign issuers). */
  dividendsReceived: number;
  /** valueAfterSale vs invested. */
  gainPct: number;
  series: PlanPoint[];
};

/** YYYY-MM-DD plus `n` calendar months, clamped to the month's last day
 * (Jan 31 + 1 month → Feb 28/29). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const total = (m - 1) + n;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Largest whole number of board lots `cash` can buy at `price`, fees
 * included. */
export function affordableShares(cash: number, price: number): number {
  if (!(price > 0) || !(cash > 0)) return 0;
  const lot = pseBoardLot(price);
  let lots = Math.floor(cash / (lot * price));
  while (lots > 0 && lots * lot * price + buyFeePhp(lots * lot * price) > cash) lots--;
  return lots * lot;
}

/**
 * Core engine, shared by cost averaging and the lump-sum comparison so the
 * two follow identical rules:
 *  - on each buy date (the monthly schedule), add that date's contribution
 *    to cash and buy as many whole board lots as cash covers after fees;
 *    the remainder carries over;
 *  - on each ex-date, shares held before that day earn the dividend, net of
 *    withholding tax — reinvested at the next buy date, or kept as cash;
 *  - dividends are processed before buys, since buying on the ex-date
 *    doesn't earn that dividend.
 */
function run(
  bars: PlannerBar[],
  dividends: PlannerDividend[],
  buyDates: Set<string>,
  contributions: Map<string, number>,
  reinvestDividends: boolean,
  withholdingRate: number,
): Omit<PlanResult, "startDate" | "endDate" | "months" | "gainPct"> {
  const divs = [...dividends].sort((a, b) => a.exDate.localeCompare(b.exDate));
  let divIdx = 0;
  // Dividends with ex-dates before the first bar can't apply.
  while (divIdx < divs.length && divs[divIdx]!.exDate <= bars[0]!.tradeDate) divIdx++;

  let shares = 0;
  let cash = 0;
  let keptDividends = 0;
  let invested = 0;
  let feesPaid = 0;
  let dividendsReceived = 0;
  const series: PlanPoint[] = [];

  for (const bar of bars) {
    while (divIdx < divs.length && divs[divIdx]!.exDate <= bar.tradeDate) {
      const net = shares * divs[divIdx]!.amountPerShare * (1 - withholdingRate);
      dividendsReceived += net;
      if (reinvestDividends) cash += net;
      else keptDividends += net;
      divIdx++;
    }

    if (buyDates.has(bar.tradeDate)) {
      const contribution = contributions.get(bar.tradeDate) ?? 0;
      cash += contribution;
      invested += contribution;
      const qty = affordableShares(cash, bar.close);
      if (qty > 0) {
        const value = qty * bar.close;
        const fee = buyFeePhp(value);
        cash -= value + fee;
        feesPaid += fee;
        shares += qty;
      }
      series.push({
        date: bar.tradeDate,
        invested,
        value: shares * bar.close + cash + keptDividends,
      });
    }
  }

  const last = bars.at(-1)!;
  const marketValue = shares * last.close;
  const value = marketValue + cash + keptDividends;
  if (series.at(-1)?.date !== last.tradeDate) {
    series.push({ date: last.tradeDate, invested, value });
  }
  return {
    invested,
    shares,
    cash: cash + keptDividends,
    value,
    valueAfterSale: value - sellFeePhp(marketValue),
    feesPaid,
    dividendsReceived,
    series,
  };
}

/** Each month's buy date: the first trading day on or after start + k
 * months. */
function monthlyBuyDates(bars: PlannerBar[], startDate: string): string[] {
  const dates: string[] = [];
  const last = bars.at(-1)!.tradeDate;
  let i = 0;
  for (let k = 0; ; k++) {
    const target = addMonths(startDate, k);
    if (target > last) break;
    while (i < bars.length && bars[i]!.tradeDate < target) i++;
    if (i >= bars.length) break;
    if (dates.at(-1) !== bars[i]!.tradeDate) dates.push(bars[i]!.tradeDate);
  }
  return dates;
}

export type PlanInput = {
  bars: PlannerBar[];
  dividends: PlannerDividend[];
  monthlyPhp: number;
  startDate: string;
  reinvestDividends: boolean;
  /** Tax taken from each dividend; defaults to the 10% Philippine rate. */
  withholdingRate?: number;
};

function finish(
  core: ReturnType<typeof run>,
  startDate: string,
  endDate: string,
  months: number,
): PlanResult {
  return {
    ...core,
    startDate,
    endDate,
    months,
    gainPct: core.invested > 0 ? ((core.valueAfterSale - core.invested) / core.invested) * 100 : 0,
  };
}

/** Peso cost averaging: `monthlyPhp` every month from startDate (clamped to
 * the first available trading day) to the last bar. Null if there's no
 * price data on or after startDate. */
export function simulateCostAveraging(input: PlanInput): PlanResult | null {
  const bars = [...input.bars]
    .filter((b) => b.tradeDate >= input.startDate && b.close > 0)
    .sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  if (bars.length === 0) return null;

  const start = bars[0]!.tradeDate;
  const buyDates = monthlyBuyDates(bars, start);
  const contributions = new Map(buyDates.map((d) => [d, input.monthlyPhp]));
  const core = run(bars, input.dividends, new Set(buyDates), contributions, input.reinvestDividends, input.withholdingRate ?? DIVIDEND_WITHHOLDING_RATE);
  return finish(core, start, bars.at(-1)!.tradeDate, buyDates.length);
}

/** The same total money invested all at once on the first day, with the
 * same dividend and reinvestment rules — the comparison people ask about. */
export function simulateLumpSum(input: PlanInput, totalPhp: number): PlanResult | null {
  const bars = [...input.bars]
    .filter((b) => b.tradeDate >= input.startDate && b.close > 0)
    .sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  if (bars.length === 0) return null;

  const start = bars[0]!.tradeDate;
  // Keep the monthly dates as buy opportunities so reinvested dividends
  // get deployed on the same schedule as the cost-averaging plan.
  const buyDates = monthlyBuyDates(bars, start);
  const contributions = new Map([[start, totalPhp]]);
  const core = run(bars, input.dividends, new Set(buyDates), contributions, input.reinvestDividends, input.withholdingRate ?? DIVIDEND_WITHHOLDING_RATE);
  return finish(core, start, bars.at(-1)!.tradeDate, buyDates.length);
}
