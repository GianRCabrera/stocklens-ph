import { unstable_cache } from "next/cache";

import { manilaToday } from "@/lib/dates/manila";
import { query } from "@/lib/db/client";
import { isDbMarketEnabled } from "@/lib/db/config";
import {
  buildIncomeRows,
  upcomingDividends,
  type CompanyInfo,
  type DividendEventInput,
  type IncomeRow,
  type UpcomingDividend,
} from "@/lib/dividends/income";
import { addMonths } from "@/lib/planner/simulate";
import { getDividendCoverageStart } from "@/lib/market/dividends-repository";
import { getPseCompanyByTicker } from "@/lib/pse/universe";

export type DividendIncomeData = {
  asOf: string;
  /** When dividend data becomes dependable; the 12-month figures are
   * incomplete if this is less than a year before asOf. */
  coverageStart: string | null;
  rows: IncomeRow[];
  upcoming: UpcomingDividend[];
};

/** node-postgres DATE → local-midnight Date; read with local accessors. */
function iso(d: Date | string): string {
  if (!(d instanceof Date)) return String(d).slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function company(symbol: string): CompanyInfo | null {
  const c = getPseCompanyByTicker(symbol);
  if (!c || c.status !== "listed") return null;
  return { ticker: c.ticker, path: c.path, name: c.companyName, sector: c.sector };
}

async function load(asOf: string): Promise<Omit<DividendIncomeData, "coverageStart">> {
  const from = addMonths(asOf, -12);
  const [dividendRows, quoteRows, yearAgoRows, liquidityRows] = await Promise.all([
    query<{ symbol: string; ex_date: Date | string; payment_date: Date | string | null; amount_per_share: string }>(
      `SELECT symbol, ex_date, payment_date, amount_per_share
         FROM market_dividends
        WHERE security_type = 'COMMON' AND dividend_type = 'CASH'
          AND amount_per_share IS NOT NULL
          AND ex_date > $1::date`,
      [from],
    ),
    query<{ symbol: string; last_close: string }>(
      `SELECT symbol, last_close FROM market_quotes_latest`,
    ),
    // Last close on or before the same day a year ago.
    query<{ symbol: string; close: string }>(
      `SELECT DISTINCT ON (symbol) symbol, close
         FROM market_bars_daily
        WHERE trade_date <= $1::date AND trade_date > $1::date - 14
        ORDER BY symbol, trade_date DESC`,
      [from],
    ),
    // Same liquidity measure as the realistic backtest: median daily value.
    query<{ symbol: string; median_value: string }>(
      `SELECT symbol, percentile_cont(0.5) WITHIN GROUP (ORDER BY close * volume) AS median_value
         FROM market_bars_daily
        WHERE trade_date > $1::date - 90 AND volume IS NOT NULL
        GROUP BY symbol`,
      [asOf],
    ),
  ]);

  const dividends: DividendEventInput[] = dividendRows.map((r) => ({
    symbol: r.symbol,
    exDate: iso(r.ex_date),
    paymentDate: r.payment_date != null ? iso(r.payment_date) : null,
    amountPerShare: Number(r.amount_per_share),
  }));
  const prices = new Map(quoteRows.map((r) => [r.symbol, Number(r.last_close)]));
  const inputs = {
    asOf,
    dividends,
    prices,
    pricesYearAgo: new Map(yearAgoRows.map((r) => [r.symbol, Number(r.close)])),
    medianValues: new Map(liquidityRows.map((r) => [r.symbol, Number(r.median_value)])),
    company,
  };
  return { asOf, rows: buildIncomeRows(inputs), upcoming: upcomingDividends(inputs) };
}

/** Everything the dividend income page shows. Null in static mode, which
 * has no dividend history. Cached for an hour; dividends refresh weekly
 * and prices daily. */
export async function getDividendIncomeData(): Promise<DividendIncomeData | null> {
  if (!isDbMarketEnabled()) return null;
  const asOf = manilaToday();
  const [data, coverageStart] = await Promise.all([
    unstable_cache(() => load(asOf), ["dividend-income", asOf], {
      revalidate: 3600,
      tags: ["market-dividends"],
    })(),
    getDividendCoverageStart(),
  ]);
  return { ...data, coverageStart };
}
