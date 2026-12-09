"use client";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { tickerToSymbol } from "@/lib/market/symbol";
import { formatPhp } from "@/lib/planner/format";
import type { CalendarItem, CalendarStatus, DividendCalendar } from "@/lib/portfolio/dividend-calendar";
import { cn } from "@/lib/utils";

const STATUS_LABEL: Record<CalendarStatus, string> = {
  paying: "Being paid",
  declared: "Declared",
  estimate: "Estimate",
};

function monthName(month: string, style: "short" | "long"): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-PH", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

function dayName(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function perShare(n: number): string {
  // Centavo fractions matter below ₱1 (₱0.0441); above it, two places.
  const max = n < 1 ? 4 : 2;
  return `₱${n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: max })}`;
}

function when(item: CalendarItem): string {
  if (item.status === "estimate") {
    return `around ${dayName(item.paymentDate ?? item.exDate)}, if it repeats`;
  }
  const ex = item.status === "paying" ? `went ex ${dayName(item.exDate)}` : `ex ${dayName(item.exDate)}`;
  return item.paymentDate ? `${ex} · paid ${dayName(item.paymentDate)}` : `${ex} · payment date not set`;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

/** Dividend cash for the next 12 months by the month it should land:
 * what's announced, and what last year's payments suggest. */
export function DividendCalendarCard({
  calendar,
  openCost,
}: {
  calendar: DividendCalendar;
  /** What the shares still held cost, for the yield on cost. */
  openCost: number;
}) {
  const peak = Math.max(...calendar.months.map((m) => m.total), 0);
  const withItems = calendar.months.filter((m) => m.items.length > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dividend calendar</CardTitle>
        <CardDescription className="mt-1">
          Cash your stocks should pay over the next 12 months, after withholding tax, in the
          month it lands. Estimates assume each stock pays what it did a year earlier.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {calendar.total === 0 ? (
          <p className="text-sm text-muted-foreground">
            None of your stocks has a dividend declared, or paid one in the past year.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Next 12 months" value={formatPhp(calendar.total)} sub="after tax" />
              <Stat label="Announced" value={formatPhp(calendar.confirmed)} sub="declared or being paid" />
              <Stat label="Estimated" value={formatPhp(calendar.estimated)} sub="from last year's payments" />
              {openCost > 0 ? (
                <Stat
                  label="Yield on your cost"
                  value={`${((calendar.total / openCost) * 100).toFixed(1)}%`}
                  sub="a year, after tax"
                />
              ) : null}
            </div>

            <div aria-hidden className="space-y-2">
              <div className="flex h-24 items-end gap-1 sm:gap-2">
                {calendar.months.map((m) => {
                  const pct = (v: number) => (peak > 0 ? (v / peak) * 100 : 0);
                  return (
                    <div key={m.month} className="flex h-full flex-1 flex-col justify-end" title={`${monthName(m.month, "long")}: ${formatPhp(m.total)}`}>
                      {m.total - m.confirmed > 0 ? (
                        <div
                          className="rounded-t-sm border border-b-0 border-dashed border-primary/50 bg-primary/15"
                          style={{ height: `${pct(m.total - m.confirmed)}%` }}
                        />
                      ) : null}
                      {m.confirmed > 0 ? (
                        <div
                          className={cn("bg-primary", m.total - m.confirmed === 0 && "rounded-t-sm")}
                          style={{ height: `${pct(m.confirmed)}%` }}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-1 border-t pt-1 sm:gap-2">
                {calendar.months.map((m) => (
                  <span key={m.month} className="flex-1 text-center text-[10px] text-muted-foreground sm:text-xs">
                    {monthName(m.month, "short")}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-primary" /> Announced
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-primary/50 bg-primary/15" /> Estimated
                </span>
              </div>
            </div>

            <ol className="space-y-4">
              {withItems.map((m) => (
                <li key={m.month}>
                  <h3 className="flex justify-between border-b pb-1 text-sm font-medium">
                    <span>{monthName(m.month, "long")}</span>
                    <span className="tabular-nums">{formatPhp(m.total)}</span>
                  </h3>
                  <ul className="divide-y text-sm">
                    {m.items.map((it) => (
                      <li
                        key={`${it.ticker}-${it.exDate}-${it.status}`}
                        className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 py-2"
                      >
                        <span className="min-w-0">
                          <span className="font-medium">{tickerToSymbol(it.ticker)}</span>{" "}
                          <Badge
                            variant={it.status === "estimate" ? "outline" : "secondary"}
                            className="ml-1 align-middle"
                          >
                            {STATUS_LABEL[it.status]}
                          </Badge>
                          <span className="block text-xs text-muted-foreground">
                            {it.shares.toLocaleString()} shares × {perShare(it.amountPerShare)} · {when(it)}
                          </span>
                        </span>
                        <span className={cn("tabular-nums", it.status === "estimate" && "text-muted-foreground")}>
                          {it.status === "estimate" ? "≈ " : ""}
                          {formatPhp(it.net)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </>
        )}
      </CardContent>
    </Card>
  );
}
