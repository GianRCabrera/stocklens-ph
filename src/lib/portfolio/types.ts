import type { PortfolioMarket } from "@/lib/portfolio/compute";
import type { HistoryBar } from "@/lib/portfolio/history";

export type PortfolioMarketResponse =
  | { available: false; reason: "static" }
  | ({
      available: true;
      dividendDataFrom: string | null;
      /** Weekly closes per ticker over about five years, for the history chart. */
      history: Record<string, HistoryBar[]>;
    } & PortfolioMarket);

export const PORTFOLIO_BENCHMARK_TICKER = "FMETF.PS";
export const PORTFOLIO_MAX_TICKERS = 50;
