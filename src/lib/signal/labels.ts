import type { SignalAction } from "@/lib/signal/types";

/** Deliberately not "Buy" / "Avoid": the realistic backtest (npm run
 * backtest:signal) shows these 7-day calls lose money after costs, so the
 * label describes what the models lean toward, not what to do. Shared by
 * the UI badge and the signal-change issue script. */
export const SIGNAL_LABEL: Record<SignalAction, string> = {
  buy: "Models lean up",
  hold: "Neutral",
  avoid: "Models lean down",
};
