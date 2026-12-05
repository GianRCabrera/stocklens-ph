"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SignalStatsTable } from "@/components/signal/signal-stats-table";
import { journalNetStats, journalStats, leanDownSummary } from "@/lib/journal/stats";
import type { JournalEntry } from "@/lib/journal/types";
import { formatPct } from "@/lib/signal/format";

export function JournalSummary({ entries }: { entries: JournalEntry[] }) {
  const { byAction, baselineAvgReturnPct } = journalStats(entries);
  const resolvedCount = entries.filter((e) => e.status === "resolved").length;
  const net = journalNetStats(entries);
  const leanDown = leanDownSummary(entries);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Track Record</CardTitle>
        <CardDescription className="mt-1">
          {`Computed from your ${resolvedCount} resolved ${resolvedCount === 1 ? "call" : "calls"} only — pending calls don't count until their horizon has passed.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {resolvedCount === 0 ? (
          <div className="flex h-24 items-center justify-center rounded-lg border border-dashed text-center text-sm text-muted-foreground">
            Nothing resolved yet — check back once a logged call&apos;s horizon has
            passed.
          </div>
        ) : (
          <>
            <SignalStatsTable byAction={byAction} countLabel="Calls" />
            <p className="text-xs text-muted-foreground">
              Baseline (any resolved call regardless of signal): {formatPct(baselineAvgReturnPct)}
              .
            </p>
            <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
              <div className="font-medium">Against costs and the market</div>
              {net.count > 0 ? (
                <p className="text-muted-foreground">
                  Your {net.count} &ldquo;models lean up&rdquo;{" "}
                  {net.count === 1 ? "call" : "calls"} averaged{" "}
                  <strong className="text-foreground">{formatPct(net.netAvgPct)}</strong> after
                  fees, tax and spread —{" "}
                  <strong className="text-foreground">
                    {formatPct(net.excessVsBenchmarkPct)}
                  </strong>{" "}
                  versus holding the PSEi over the same days.
                </p>
              ) : (
                <p className="text-muted-foreground">
                  No resolved &ldquo;models lean up&rdquo; calls yet.
                </p>
              )}
              {leanDown.count > 0 ? (
                <p className="text-muted-foreground">
                  On your {leanDown.count} &ldquo;models lean down&rdquo;{" "}
                  {leanDown.count === 1 ? "call" : "calls"}, the stock did{" "}
                  <strong className="text-foreground">
                    {formatPct(leanDown.avgVsBenchmarkPct)}
                  </strong>{" "}
                  versus the PSEi on average (negative means staying out helped).
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                If these numbers stay negative over many calls, holding the index would have
                done better than acting on them.
              </p>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
