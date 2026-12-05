import type { PriceDirection } from "@/lib/market/change-direction";
import { netReturnPct, stockVsBenchmarkPct } from "@/lib/journal/stats";
import type { JournalEntry } from "@/lib/journal/types";
import { formatPct } from "@/lib/signal/format";

export function returnDirection(value: number | null): PriceDirection {
  if (value == null || value === 0) return "flat";
  return value > 0 ? "up" : "down";
}

/** The second line under a resolved call's outcome: what it was worth after
 * costs and next to the index. "Lean up" calls are trades (net + PSEi);
 * "lean down" calls mean staying out, so the stock-vs-PSEi gap is what
 * matters (negative = staying out helped). Neutral calls show nothing. */
export function OutcomeVsMarket({ entry }: { entry: JournalEntry }) {
  if (entry.status !== "resolved") return null;

  if (entry.action === "buy") {
    const net = netReturnPct(entry);
    if (net == null && entry.benchmarkReturnPct == null) return null;
    return (
      <span className="block text-xs text-muted-foreground tabular-nums">
        After costs {formatPct(net)} · PSEi {formatPct(entry.benchmarkReturnPct)}
      </span>
    );
  }

  if (entry.action === "avoid") {
    const gap = stockVsBenchmarkPct(entry);
    if (gap == null) return null;
    return (
      <span className="block text-xs text-muted-foreground tabular-nums">
        Stock vs PSEi {formatPct(gap)}
      </span>
    );
  }

  return null;
}
