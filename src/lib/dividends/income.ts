import { dividendWithholdingRate } from "@/lib/market/pse-fees";
import { addMonths, affordableShares } from "@/lib/planner/simulate";

/** One common-share cash dividend, by stock symbol (e.g. "BDO"). */
export type DividendEventInput = {
  symbol: string;
  exDate: string;
  paymentDate: string | null;
  amountPerShare: number;
};

export type CompanyInfo = { ticker: string; path: string; name: string; sector: string };

export type IncomeRow = CompanyInfo & {
  symbol: string;
  price: number;
  /** Cash paid per share with ex-dates in the past 12 months. */
  ttmPerShare: number;
  payments: number;
  grossYieldPct: number;
  /** After the 10% final withholding tax. */
  netYieldPct: number;
  /** Price change over the past year; null without a price a year back. */
  priceChange1yPct: number | null;
  /** Price change plus the dividends paid (net), as a % of the price a
   * year ago — what holding it for the year actually returned. */
  totalReturn1yPct: number | null;
  /** Median daily traded value over ~3 months; null if unknown. */
  medianValuePhp: number | null;
  lastExDate: string;
  nextExDate: string | null;
};

export type UpcomingDividend = CompanyInfo & {
  symbol: string;
  exDate: string;
  paymentDate: string | null;
  amountPerShare: number;
  netPerShare: number;
  /** This one payment, after tax, as a % of the current price. */
  netYieldPct: number | null;
};

/** A price drop this big over the year usually means the market expects
 * the dividend to be cut — the classic yield trap. */
export const YIELD_TRAP_DROP_PCT = -30;

const net = (gross: number, symbol: string) => gross * (1 - dividendWithholdingRate(symbol));

export type IncomeInputs = {
  asOf: string;
  dividends: DividendEventInput[];
  prices: Map<string, number>;
  pricesYearAgo: Map<string, number>;
  medianValues: Map<string, number>;
  company: (symbol: string) => CompanyInfo | null;
};

/** Stocks that paid a common cash dividend in the 12 months to `asOf`,
 * highest after-tax yield first. Stocks without a current price or a
 * company record are left out. */
export function buildIncomeRows(input: IncomeInputs): IncomeRow[] {
  const from = addMonths(input.asOf, -12);
  const bySymbol = new Map<string, DividendEventInput[]>();
  for (const d of input.dividends) {
    const list = bySymbol.get(d.symbol) ?? [];
    list.push(d);
    bySymbol.set(d.symbol, list);
  }

  const rows: IncomeRow[] = [];
  for (const [symbol, events] of bySymbol) {
    const past = events.filter((e) => e.exDate > from && e.exDate <= input.asOf);
    if (past.length === 0) continue;
    const price = input.prices.get(symbol);
    const company = input.company(symbol);
    if (!price || price <= 0 || !company) continue;

    const ttmPerShare = past.reduce((s, e) => s + e.amountPerShare, 0);
    const yearAgo = input.pricesYearAgo.get(symbol);
    const future = events
      .filter((e) => e.exDate > input.asOf)
      .sort((a, b) => a.exDate.localeCompare(b.exDate));

    rows.push({
      ...company,
      symbol,
      price,
      ttmPerShare,
      payments: past.length,
      grossYieldPct: (ttmPerShare / price) * 100,
      netYieldPct: (net(ttmPerShare, symbol) / price) * 100,
      priceChange1yPct: yearAgo ? (price / yearAgo - 1) * 100 : null,
      totalReturn1yPct: yearAgo ? ((price + net(ttmPerShare, symbol)) / yearAgo - 1) * 100 : null,
      medianValuePhp: input.medianValues.get(symbol) ?? null,
      lastExDate: past.map((e) => e.exDate).sort().at(-1)!,
      nextExDate: future[0]?.exDate ?? null,
    });
  }
  return rows.sort((a, b) => b.netYieldPct - a.netYieldPct);
}

/** Declared dividends with ex-dates in the next `days` days, soonest
 * first. You must own the shares before the ex-date to receive one. */
export function upcomingDividends(
  input: Pick<IncomeInputs, "asOf" | "dividends" | "prices" | "company">,
  days = 60,
): UpcomingDividend[] {
  const until = new Date(`${input.asOf}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + days);
  const untilIso = until.toISOString().slice(0, 10);

  const out: UpcomingDividend[] = [];
  for (const d of input.dividends) {
    if (d.exDate <= input.asOf || d.exDate > untilIso) continue;
    const company = input.company(d.symbol);
    if (!company) continue;
    const price = input.prices.get(d.symbol);
    out.push({
      ...company,
      symbol: d.symbol,
      exDate: d.exDate,
      paymentDate: d.paymentDate,
      amountPerShare: d.amountPerShare,
      netPerShare: net(d.amountPerShare, d.symbol),
      netYieldPct: price && price > 0 ? (net(d.amountPerShare, d.symbol) / price) * 100 : null,
    });
  }
  return out.sort((a, b) => a.exDate.localeCompare(b.exDate) || a.symbol.localeCompare(b.symbol));
}

/** Yearly after-tax income from putting `amountPhp` into one stock at
 * today's price, if it pays what it paid in the past 12 months. Whole
 * board lots only, buying fees included — so small amounts in pricey
 * stocks can buy nothing. */
export function annualIncomeFor(
  amountPhp: number,
  row: Pick<IncomeRow, "symbol" | "price" | "ttmPerShare">,
) {
  const shares = affordableShares(amountPhp, row.price);
  return { shares, netIncomePhp: shares * net(row.ttmPerShare, row.symbol) };
}
