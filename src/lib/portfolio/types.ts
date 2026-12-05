import type { PortfolioMarket } from "@/lib/portfolio/compute";

export type PortfolioMarketResponse =
  | { available: false; reason: "static" }
  | ({ available: true; dividendDataFrom: string | null } & PortfolioMarket);

export const PORTFOLIO_BENCHMARK_TICKER = "FMETF.PS";
export const PORTFOLIO_MAX_TICKERS = 50;
