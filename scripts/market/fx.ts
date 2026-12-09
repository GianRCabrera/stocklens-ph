/**
 * Pesos for dividends declared in another currency (Manulife and Sun Life
 * in CAD, a few filers in USD). Rates come from Yahoo's daily FX closes.
 * The conversion uses the close on or before the ex-date: the amount a
 * holder is owed is fixed then, though the broker converts on payment day,
 * so the peso figure is an estimate to within a few days' FX move.
 */
import type { DividendCurrency, DividendEvent } from "./pse-edge-fundamentals";
import { fetchYahooDailyBars } from "./yahoo-eod";

export type ForeignCurrency = Exclude<DividendCurrency, "PHP">;

/** Daily PHP per unit of foreign currency, ascending by date. */
export type FxSeries = Array<{ date: string; rate: number }>;

/** The latest rate on or before `isoDate`; null if the series starts after
 * it. A future ex-date (declared but not yet reached) gets the latest. */
export function fxRateOnOrBefore(series: FxSeries, isoDate: string): number | null {
  let rate: number | null = null;
  for (const point of series) {
    if (point.date > isoDate) break;
    rate = point.rate;
  }
  return rate;
}

/** Fills amountPerShare for foreign-currency events, rounded to 4 decimal
 * places (centavo fractions, like the peso rates EDGE lists). Events
 * without a usable rate keep a null amount. */
export function convertForeignAmounts(
  events: DividendEvent[],
  fx: Partial<Record<ForeignCurrency, FxSeries>>,
): DividendEvent[] {
  return events.map((e) => {
    if (!e.foreignAmount || e.amountPerShare != null) return e;
    const series = fx[e.foreignAmount.currency];
    const rate = series ? fxRateOnOrBefore(series, e.exDate) : null;
    if (rate == null) return e;
    return {
      ...e,
      amountPerShare: Math.round(e.foreignAmount.amount * rate * 10000) / 10000,
    };
  });
}

/** PHP per CAD from USD/PHP ÷ USD/CAD on the days both have a close.
 * Yahoo's direct CADPHP=X pair returns only the latest day, while both
 * USD pairs carry full daily history. */
export function crossViaUsd(usdPhp: FxSeries, usdCad: FxSeries): FxSeries {
  const cadByDate = new Map(usdCad.map((p) => [p.date, p.rate]));
  const out: FxSeries = [];
  for (const p of usdPhp) {
    const cad = cadByDate.get(p.date);
    if (cad && cad > 0) out.push({ date: p.date, rate: p.rate / cad });
  }
  return out;
}

async function fetchPair(yahooSymbol: string): Promise<FxSeries> {
  // About two years: EDGE lists roughly the last year of dividends, so
  // that covers every ex-date it shows.
  const bars = await fetchYahooDailyBars(yahooSymbol, 730, 0);
  return bars
    .map((b) => ({ date: b.tradeDate, rate: b.close }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchFxSeries(currency: ForeignCurrency): Promise<FxSeries> {
  const usdPhp = await fetchPair("USDPHP=X");
  if (currency === "USD") return usdPhp;
  return crossViaUsd(usdPhp, await fetchPair("USDCAD=X"));
}
