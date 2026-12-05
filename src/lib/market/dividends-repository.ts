import { unstable_cache } from "next/cache";

import { query } from "@/lib/db/client";
import { isDbMarketEnabled } from "@/lib/db/config";
import { tickerToSymbol } from "@/lib/market/symbol";

/** A cash dividend on the common shares — what a regular shareholder
 * actually receives. */
export type CashDividend = {
  exDate: string;
  paymentDate: string | null;
  amountPerShare: number;
};

type DividendRow = {
  ex_date: Date | string;
  payment_date: Date | string | null;
  amount_per_share: string;
};

/** Same DATE-column caveat as bars-repository.ts: node-postgres returns
 * local-midnight Dates, so read them with local accessors. */
function dateOnlyToIso(d: Date | string): string {
  if (!(d instanceof Date)) return String(d).slice(0, 10);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export async function fetchCashDividends(ticker: string): Promise<CashDividend[]> {
  if (!isDbMarketEnabled()) return [];
  const rows = await query<DividendRow>(
    `SELECT ex_date, payment_date, amount_per_share
     FROM market_dividends
     WHERE symbol = $1
       AND security_type = 'COMMON'
       AND dividend_type = 'CASH'
       AND amount_per_share IS NOT NULL
     ORDER BY ex_date ASC`,
    [tickerToSymbol(ticker)],
  );
  return rows.map((r) => ({
    exDate: dateOnlyToIso(r.ex_date),
    paymentDate: r.payment_date != null ? dateOnlyToIso(r.payment_date) : null,
    amountPerShare: Number(r.amount_per_share),
  }));
}

/** Cached for an hour; dividends change at most weekly (dividends-refresh.yml).
 * Empty in static mode. */
export async function getCashDividends(ticker: string): Promise<CashDividend[]> {
  if (!isDbMarketEnabled()) return [];
  const symbol = tickerToSymbol(ticker);
  return unstable_cache(() => fetchCashDividends(ticker), ["market-dividends", symbol], {
    revalidate: 3600,
    tags: [`market-dividends:${symbol}`],
  })();
}

/** When our dividend data becomes dependable: before this, a missing
 * dividend means "no data", not "didn't pay". PSE EDGE lists about a year
 * of history, plus a few stray older rows for companies that rarely pay —
 * so this is the 5th-percentile common cash ex-date rather than the
 * minimum, which those strays would drag back years. The weekly ingest
 * only adds rows, so the date moves earlier as history accumulates. */
export async function getDividendCoverageStart(): Promise<string | null> {
  if (!isDbMarketEnabled()) return null;
  return unstable_cache(
    async () => {
      const rows = await query<{ min: Date | string | null }>(
        `SELECT percentile_disc(0.05) WITHIN GROUP (ORDER BY ex_date) AS min
           FROM market_dividends
          WHERE security_type = 'COMMON' AND dividend_type = 'CASH'`,
      );
      const min = rows[0]?.min;
      return min != null ? dateOnlyToIso(min) : null;
    },
    ["market-dividends-coverage"],
    { revalidate: 3600, tags: ["market-dividends"] },
  )();
}
