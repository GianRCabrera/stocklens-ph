import { ShieldAlert } from "lucide-react";

import { formatPct } from "@/lib/signal/format";
import type { StockSignalReality } from "@/lib/signal/reality-service";
import { verdictKind, type VerdictKind } from "@/lib/signal/reality-format";
import type { SignalRealitySummary } from "@/lib/signal/reality-summary";
import { cn } from "@/lib/utils";

const MIN_STOCK_CALLS_TO_JUDGE = 30;

const VERDICT_LABEL = {
  edge: "Possible edge",
  inconsistent: "Inconsistent",
  "no-edge": "No edge after costs",
  inconclusive: "Inconclusive",
} as const;

const VERDICT_EXPLAINER: Record<VerdictKind, string> = {
  edge: "These calls beat the index after costs in both halves of the period — still paper-trade them before trusting them.",
  inconsistent: "They beat the index overall, but not consistently over time.",
  "no-edge": "In other words, acting on these calls would have done worse than just holding the index.",
  inconclusive: "There aren't enough past calls yet to judge.",
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="tabular-nums font-semibold">{value}</div>
    </div>
  );
}

/** "Would acting on this have made money?" panel under the signal: the
 * market-wide net-of-cost result (weekly snapshot) plus this stock's own
 * lean-up calls over the last year (db mode only). */
export function SignalRealityCheck({
  summary,
  stock,
}: {
  summary: SignalRealitySummary;
  stock: StockSignalReality | null;
}) {
  const kind = verdictKind(summary.verdict);
  const updated = summary.generatedAt.slice(0, 10);

  return (
    <section
      aria-labelledby="signal-reality-heading"
      className="space-y-3 rounded-lg border bg-muted/30 p-4"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3
          id="signal-reality-heading"
          className="flex items-start gap-2 text-sm font-semibold"
        >
          <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          Reality check: would acting on &ldquo;models lean up&rdquo; have paid?
        </h3>
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 text-xs font-medium",
            kind === "edge"
              ? "border-trend-up/40 text-trend-up"
              : kind === "no-edge"
                ? "border-trend-down/40 text-trend-down"
                : "border-trend-mixed/45 text-trend-mixed",
          )}
        >
          {VERDICT_LABEL[kind]}
        </span>
      </div>

      <p className="text-sm text-muted-foreground">
        Across all liquid PSE stocks, {summary.liquid.count.toLocaleString()}{" "}
        past &ldquo;lean up&rdquo; calls held {summary.horizonDays} trading days returned{" "}
        <strong className="text-foreground">{formatPct(summary.liquid.netAvgPct)}</strong>{" "}
        on average after fees, tax and spread —{" "}
        <strong className="text-foreground">
          {formatPct(summary.liquid.excessVsBenchmarkPct)}
        </strong>{" "}
        versus simply holding the PSEi. {VERDICT_EXPLAINER[kind]}
      </p>

      {stock && stock.count > 0 ? (
        <div className="space-y-2 border-t pt-3">
          <div className="text-xs font-medium text-muted-foreground">
            This stock, past year
          </div>
          <div className="grid grid-cols-3 gap-4">
            <Stat label="Lean-up calls" value={String(stock.count)} />
            <Stat label="Avg after costs" value={formatPct(stock.netAvgPct)} />
            <Stat label="vs PSEi" value={formatPct(stock.excessVsBenchmarkPct)} />
          </div>
          {stock.count < MIN_STOCK_CALLS_TO_JUDGE ? (
            <p className="text-xs text-muted-foreground">
              Too few calls to judge this stock on its own — lean on the market-wide
              result above.
            </p>
          ) : null}
        </div>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Costs assume ~{summary.feesPct.toFixed(2)}% round-trip fees and taxes plus one
        tick of spread (a lower bound). Market-wide result updated {updated}. Educational
        only — not a recommendation to buy or sell.
      </p>
    </section>
  );
}
