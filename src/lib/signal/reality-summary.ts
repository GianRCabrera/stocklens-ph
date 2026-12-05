import rawSummary from "../../../data/signal-reality.json";

import type { RealityReport } from "@/lib/signal/realistic-backtest";

/** Market-wide "realistic BUY trading" result, written weekly by
 * `npm run backtest:signal -- --write-summary` (signal-reality.yml) and
 * committed as data/signal-reality.json. A static import, so the reality
 * check works in both static and db deployments. */
export type SignalRealitySummary = RealityReport & {
  generatedAt: string;
  horizonDays: number;
  feesPct: number;
  minValuePhp: number;
};

export function getSignalRealitySummary(): SignalRealitySummary {
  return rawSummary as SignalRealitySummary;
}
