"use client";

import { useEffect, useMemo, useState } from "react";

import { PlannerChart } from "@/components/planner/planner-chart-lazy";
import { TickerCombobox } from "@/components/shared/ticker-combobox";
import { dividendWithholdingRate } from "@/lib/market/pse-fees";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { manilaToday } from "@/lib/dates/manila";
import {
  PLANNER_BENCHMARK_TICKER,
  PLANNER_DEFAULT_MONTHLY_PHP,
  PLANNER_DEFAULT_TICKER,
  PLANNER_MAX_MONTHLY_PHP,
  PLANNER_MAX_YEARS,
  PLANNER_MIN_MONTHLY_PHP,
} from "@/lib/planner/constants";
import { formatPhp, formatSignedPct, yearsBefore } from "@/lib/planner/format";
import type { PlanResult } from "@/lib/planner/simulate";
import type { PlannerResponse } from "@/lib/planner/types";
import { cn } from "@/lib/utils";

const YEAR_OPTIONS = Array.from({ length: PLANNER_MAX_YEARS }, (_, i) => i + 1);

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "up" | "down";
}) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "tabular-nums text-xl font-semibold",
          tone === "up" && "text-trend-up",
          tone === "down" && "text-trend-down",
        )}
      >
        {value}
      </div>
      {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function tone(n: number): "up" | "down" | undefined {
  return n > 0 ? "up" : n < 0 ? "down" : undefined;
}

function ComparisonRow({
  label,
  plan,
  other,
}: {
  label: string;
  plan: PlanResult;
  other: PlanResult;
}) {
  const diff = plan.valueAfterSale - other.valueAfterSale;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-t py-2 text-sm first:border-t-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">
        {formatPhp(other.valueAfterSale)}{" "}
        <span className="text-muted-foreground">({formatSignedPct(other.gainPct)})</span>
        <span className={cn("ml-2 font-medium", diff >= 0 ? "text-trend-up" : "text-trend-down")}>
          {diff >= 0 ? "your plan +" : "your plan −"}
          {formatPhp(Math.abs(diff))}
        </span>
      </span>
    </div>
  );
}

export function PlannerContent({ initialTicker }: { initialTicker?: string }) {
  const [ticker, setTicker] = useState(initialTicker ?? PLANNER_DEFAULT_TICKER);
  const [monthlyInput, setMonthlyInput] = useState(String(PLANNER_DEFAULT_MONTHLY_PHP));
  const [years, setYears] = useState(3);
  const [reinvest, setReinvest] = useState(true);
  const [result, setResult] = useState<{
    key: string;
    data?: PlannerResponse;
    error?: string;
  } | null>(null);

  const monthly = Number(monthlyInput);
  const monthlyValid =
    Number.isInteger(monthly) &&
    monthly >= PLANNER_MIN_MONTHLY_PHP &&
    monthly <= PLANNER_MAX_MONTHLY_PHP;
  const start = useMemo(() => yearsBefore(manilaToday(), years), [years]);
  const requestKey = monthlyValid
    ? new URLSearchParams({
        ticker,
        monthly: String(monthly),
        start,
        reinvest: String(reinvest),
      }).toString()
    : null;
  // The last answer stays on screen (dimmed) while the next one loads.
  const loading = requestKey !== null && result?.key !== requestKey;

  useEffect(() => {
    if (requestKey === null) return;
    const controller = new AbortController();
    fetch(`/api/planner?${requestKey}`, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json()) as PlannerResponse | { error: string };
        if (!res.ok || "error" in body) {
          throw new Error("error" in body ? body.error : `Request failed (${res.status})`);
        }
        setResult({ key: requestKey, data: body });
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setResult({ key: requestKey, error: err.message });
      });
    return () => controller.abort();
  }, [requestKey]);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Your plan</CardTitle>
          <CardDescription className="mt-1">
            Invest the same amount every month, buying whole board lots after real PSE fees.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="planner-ticker">Stock or ETF</Label>
            <TickerCombobox
              value={ticker}
              onSelect={setTicker}
              triggerId="planner-ticker"
              className="h-10"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="planner-monthly">Every month (₱)</Label>
            <Input
              id="planner-monthly"
              inputMode="numeric"
              value={monthlyInput}
              onChange={(e) => setMonthlyInput(e.target.value.replace(/[^\d]/g, ""))}
              aria-invalid={!monthlyValid}
              aria-describedby="planner-monthly-hint"
              className="h-10"
            />
            <p
              id="planner-monthly-hint"
              className={cn("text-xs", monthlyValid ? "text-muted-foreground" : "text-destructive")}
            >
              {formatPhp(PLANNER_MIN_MONTHLY_PHP)} to {formatPhp(PLANNER_MAX_MONTHLY_PHP)}.
            </p>
          </div>
          <div className="space-y-2">
            <span className="text-sm font-medium" id="planner-years-label">
              Starting
            </span>
            <div role="group" aria-labelledby="planner-years-label" className="flex flex-wrap gap-2">
              {YEAR_OPTIONS.map((y) => (
                <Button
                  key={y}
                  type="button"
                  size="sm"
                  variant={y === years ? "default" : "outline"}
                  aria-pressed={y === years}
                  onClick={() => setYears(y)}
                >
                  {y} {y === 1 ? "year" : "years"} ago
                </Button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3 self-end">
            <Switch
              id="planner-reinvest"
              checked={reinvest}
              onCheckedChange={(checked) => setReinvest(checked)}
            />
            <Label htmlFor="planner-reinvest">Reinvest dividends</Label>
          </div>
        </CardContent>
      </Card>

      <PlannerResults
        data={result?.data ?? null}
        error={result?.error ?? null}
        loading={loading}
        monthly={monthly}
        reinvest={reinvest}
      />
    </div>
  );
}

function PlannerResults({
  data,
  error,
  loading,
  monthly,
  reinvest,
}: {
  data: PlannerResponse | null;
  error: string | null;
  loading: boolean;
  monthly: number;
  reinvest: boolean;
}) {
  if (error) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center text-sm text-destructive">
        Couldn&apos;t run the plan: {error}
      </div>
    );
  }
  if (!data) {
    return <div className="h-96 animate-pulse rounded-lg border bg-muted/30" />;
  }
  if (!data.available) {
    return (
      <div className="flex h-32 items-center justify-center rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        The planner needs years of live price history, which isn&apos;t available in this
        deployment.
      </div>
    );
  }
  if (data.plan === null) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        No price history for {data.ticker} from that start date
        {data.earliestDate ? ` — data begins ${data.earliestDate}` : ""}.
      </div>
    );
  }

  const { plan, lumpSum, benchmark, dividendDataFrom } = data;
  const gain = plan.valueAfterSale - plan.invested;
  const dividendGap = dividendDataFrom != null && plan.startDate < dividendDataFrom;

  return (
    <div className={cn("space-y-6", loading && "opacity-60 transition-opacity")} aria-busy={loading}>
      <Card>
        <CardHeader>
          <CardTitle>
            {formatPhp(monthly)} a month in {data.ticker}
          </CardTitle>
          <CardDescription className="mt-1">
            {plan.months} monthly buys from {plan.startDate} to {plan.endDate}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Money put in" value={formatPhp(plan.invested)} />
            <Stat
              label="Worth now"
              value={formatPhp(plan.value)}
              sub={`${plan.shares.toLocaleString()} shares + ${formatPhp(plan.cash)} cash`}
            />
            <Stat
              label="If sold today"
              value={formatPhp(plan.valueAfterSale)}
              sub="after selling fees and tax"
            />
            <Stat
              label="Gain after all costs"
              value={`${gain >= 0 ? "+" : "−"}${formatPhp(Math.abs(gain))}`}
              sub={formatSignedPct(plan.gainPct)}
              tone={tone(gain)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Fees paid buying" value={formatPhp(plan.feesPaid)} />
            <Stat
              label={reinvest ? "Dividends reinvested" : "Dividends received"}
              value={formatPhp(plan.dividendsReceived)}
              sub={`after ${Math.round(dividendWithholdingRate(data.ticker) * 100)}% withholding tax`}
            />
          </div>

          <PlannerChart
            series={plan.series}
            benchmark={benchmark?.plan.series ?? null}
            tickerLabel={data.ticker}
            benchmarkLabel={benchmark ? benchmark.ticker : null}
          />

          <div className="rounded-lg border px-3 py-1">
            {lumpSum ? (
              <ComparisonRow
                label={`All ${formatPhp(plan.invested)} on day one instead`}
                plan={plan}
                other={lumpSum}
              />
            ) : null}
            {benchmark ? (
              <ComparisonRow
                label={`Same plan in ${benchmark.ticker} (tracks the PSEi)`}
                plan={plan}
                other={benchmark.plan}
              />
            ) : data.ticker === PLANNER_BENCHMARK_TICKER ? (
              <p className="py-2 text-sm text-muted-foreground">
                {PLANNER_BENCHMARK_TICKER} is the index-tracking comparison itself.
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-1 text-xs text-muted-foreground">
        {dividendGap ? (
          <p className="font-medium text-foreground">
            Dividends before {dividendDataFrom}{" "}aren&apos;t in our data (PSE EDGE only lists about
            a year), so returns before then are understated — more for high-dividend stocks.
          </p>
        ) : null}
        <p>
          Buys whole board lots on the first trading day of each month; leftover cash carries
          over. Fees: 0.25% commission (₱20 minimum) + 12% VAT, plus PSE and clearing fees;
          selling adds 0.1% transaction tax. Uses daily closing prices. Past results don&apos;t
          predict future ones. Educational only, not financial advice.
        </p>
      </div>
    </div>
  );
}
