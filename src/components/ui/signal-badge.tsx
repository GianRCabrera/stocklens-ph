import { Badge } from "@/components/ui/badge";
import type { SignalAction } from "@/lib/signal/types";
import { cn } from "@/lib/utils";

const signalClassName: Record<SignalAction, string> = {
  buy: "border-trend-up/40 bg-trend-up/15 text-trend-up hover:bg-trend-up/20",
  avoid: "border-trend-down/40 bg-trend-down/15 text-trend-down hover:bg-trend-down/20",
  hold: "border-trend-mixed/45 bg-trend-mixed/20 text-trend-mixed hover:bg-trend-mixed/25",
};

/** Deliberately not "Buy" / "Avoid": the realistic backtest (npm run
 * backtest:signal) shows these 7-day calls lose money after costs, so the
 * label describes what the models lean toward, not what to do. */
export const SIGNAL_LABEL: Record<SignalAction, string> = {
  buy: "Models lean up",
  hold: "Neutral",
  avoid: "Models lean down",
};

export function SignalBadge({
  action,
  className,
}: {
  action: SignalAction;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn(signalClassName[action], className)}>
      {SIGNAL_LABEL[action]}
    </Badge>
  );
}
