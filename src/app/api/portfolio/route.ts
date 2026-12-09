import { NextResponse } from "next/server";
import { z } from "zod";

import { checkRateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { manilaToday } from "@/lib/dates/manila";
import { isDbMarketEnabled } from "@/lib/db/config";
import { getDailyBars } from "@/lib/market/bars-repository";
import {
  getCashDividends,
  getDividendCoverageStart,
} from "@/lib/market/dividends-repository";
import { getLatestQuotes } from "@/lib/market/quotes-repository";
import { symbolToTicker, tickerToSymbol } from "@/lib/market/symbol";
import {
  PORTFOLIO_BENCHMARK_TICKER,
  PORTFOLIO_MAX_TICKERS,
  type PortfolioMarketResponse,
} from "@/lib/portfolio/types";
import { weeklyBars } from "@/lib/portfolio/history";
import { tickerSymbolSchema } from "@/lib/validation/ticker";

const querySchema = z.object({
  tickers: z
    .string()
    .transform((s) => [...new Set(s.split(",").map((t) => t.trim()).filter(Boolean))])
    .pipe(z.array(tickerSymbolSchema).min(1).max(PORTFOLIO_MAX_TICKERS)),
});

/** Market data for the holdings a browser has stored: latest closes, cash
 * dividends, and the comparison fund's price history. The holdings
 * themselves never leave the browser — only the ticker list is sent. */
export async function GET(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anonymous";
  const limit = await checkRateLimit(`portfolio:${ip}`);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: rateLimitHeaders(limit) },
    );
  }

  const parsed = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400, headers: rateLimitHeaders(limit) },
    );
  }

  if (!isDbMarketEnabled()) {
    return NextResponse.json<PortfolioMarketResponse>(
      { available: false, reason: "static" },
      { headers: rateLimitHeaders(limit) },
    );
  }

  const tickers = parsed.data.tickers.map(symbolToTicker);
  const [quotes, dividendLists, historyBars, benchmarkBars, dividendDataFrom] = await Promise.all([
    getLatestQuotes(tickers),
    Promise.all(tickers.map((t) => getCashDividends(t))),
    Promise.all(tickers.map((t) => getDailyBars(t, "5y"))),
    getDailyBars(PORTFOLIO_BENCHMARK_TICKER, "5y"),
    getDividendCoverageStart(),
  ]);

  const prices: Record<string, number> = {};
  for (const t of tickers) {
    const q = quotes.get(tickerToSymbol(t));
    if (q && q.lastClose > 0) prices[t] = q.lastClose;
  }

  return NextResponse.json<PortfolioMarketResponse>(
    {
      available: true,
      asOf: manilaToday(),
      prices,
      dividends: Object.fromEntries(tickers.map((t, i) => [t, dividendLists[i]!])),
      benchmark: {
        ticker: PORTFOLIO_BENCHMARK_TICKER,
        bars: benchmarkBars.map((b) => ({ tradeDate: b.tradeDate, close: b.close })),
      },
      dividendDataFrom,
      // Weekly keeps the payload small; the chart is weekly anyway.
      history: Object.fromEntries(
        tickers.map((t, i) => [
          t,
          weeklyBars(historyBars[i]!).map((b) => ({ tradeDate: b.tradeDate, close: b.close })),
        ]),
      ),
    },
    { headers: rateLimitHeaders(limit) },
  );
}
