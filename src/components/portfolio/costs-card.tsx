import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPhp } from "@/lib/planner/format";
import { MIN_COMMISSION_BREAKEVEN_PHP, type CostBreakdown } from "@/lib/portfolio/costs";
import { cn } from "@/lib/utils";

function signed(value: number): string {
  return `${value >= 0 ? "+" : "−"}${formatPhp(Math.abs(value))}`;
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: number }) {
  return (
    <div className="min-w-0 rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          "text-lg font-semibold tabular-nums",
          tone != null && tone > 0 && "text-emerald-700 dark:text-emerald-400",
          tone != null && tone < 0 && "text-destructive",
        )}
      >
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

/** What trading has cost: fees and taxes paid, the cost of selling now,
 * and the return it would have been without them. */
export function CostsCard({ costs, priced }: { costs: CostBreakdown; priced: boolean }) {
  const totalCost = costs.paid + costs.exitCost;
  let verdict: string | null = null;
  if (priced && totalCost > 0) {
    if (costs.returnBeforeCosts > 0) {
      const share = Math.round((totalCost / costs.returnBeforeCosts) * 100);
      verdict =
        costs.returnAfterCosts >= 0
          ? `Costs took ${share}% of what you made.`
          : "Costs turned a gain into a loss.";
    } else {
      verdict = `Costs added ${formatPhp(totalCost)} to a loss.`;
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>What trading has cost you</CardTitle>
        <CardDescription className="mt-1">
          Broker commission with VAT, PSE and clearing fees, and the 0.1% tax on every sale,
          estimated at standard PSE rates.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Paid so far"
            value={formatPhp(costs.paid)}
            sub={`${costs.trades} trade${costs.trades === 1 ? "" : "s"} · ${formatPhp(costs.salesTaxPaid)} of it sales tax`}
          />
          {priced ? (
            <>
              <Stat label="To sell what you hold" value={formatPhp(costs.exitCost)} sub="fees and tax if sold today" />
              <Stat
                label="Return if trading were free"
                value={signed(costs.returnBeforeCosts)}
                sub={`vs ${signed(costs.returnAfterCosts)} after costs`}
                tone={costs.returnBeforeCosts}
              />
              <Stat
                label="Costs vs money put in"
                value={`${costs.costPctOfInvested.toFixed(2)}%`}
                sub="paid + selling now"
              />
            </>
          ) : null}
        </div>
        {verdict ? <p className="text-sm font-medium">{verdict}</p> : null}
        {costs.smallTrades > 0 ? (
          <p className="text-sm text-muted-foreground">
            {costs.smallTrades} of your trades {costs.smallTrades === 1 ? "was" : "were"} under{" "}
            {formatPhp(MIN_COMMISSION_BREAKEVEN_PHP)}, so the ₱20 minimum commission applied
            instead of 0.25% — {formatPhp(costs.minimumExtra)} more in all. Buying less often in
            bigger amounts avoids it.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
