import { unstable_cache } from "next/cache";

import { isDbMarketEnabled } from "@/lib/db/config";
import { getDailyBars } from "@/lib/market/bars-repository";
import { tickerToSymbol } from "@/lib/market/symbol";
import { backtestConsensusSignal } from "@/lib/signal/backtest";
import { SIGNAL_HORIZON_DAYS } from "@/lib/signal/consensus";
import {
  buyTradesFromTrials,
  indexCloses,
  summarizeNet,
  type NetStats,
} from "@/lib/signal/realistic-backtest";

/** This stock's own "models lean up" calls over the last year, net of
 * costs and vs the PSEi. Usually too few trades for a verdict on its own —
 * the UI pairs it with the market-wide summary. */
export type StockSignalReality = NetStats & { horizonDays: number };

async function computeSignalReality(ticker: string): Promise<StockSignalReality | null> {
  const [bars, pseiBars] = await Promise.all([
    getDailyBars(ticker, "1y"),
    getDailyBars("PSEI.PS", "1y"),
  ]);
  if (bars.length === 0 || pseiBars.length === 0) return null;

  const { trials } = backtestConsensusSignal(bars, SIGNAL_HORIZON_DAYS);
  const trades = buyTradesFromTrials(
    bars,
    trials,
    indexCloses(pseiBars),
    SIGNAL_HORIZON_DAYS,
  );
  return { ...summarizeNet(trades), horizonDays: SIGNAL_HORIZON_DAYS };
}

/** Null in static mode (no bars) and for the index itself. Cached for a
 * day: the backtest replays ~70 points in time per stock and only changes
 * once a new daily bar lands. */
export async function getSignalReality(ticker: string): Promise<StockSignalReality | null> {
  if (!isDbMarketEnabled()) return null;
  const symbol = tickerToSymbol(ticker);
  if (symbol === "PSEI") return null;

  return unstable_cache(() => computeSignalReality(ticker), ["signal-reality", symbol], {
    revalidate: 86_400,
    tags: [`signal-reality:${symbol}`],
  })();
}
