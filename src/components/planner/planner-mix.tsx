"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";

import { PlannerMixChart } from "@/components/planner/planner-chart-lazy";
import { TickerCombobox } from "@/components/shared/ticker-combobox";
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
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { manilaToday } from "@/lib/dates/manila";
import { tickerToSymbol } from "@/lib/market/symbol";
import {
  PLANNER_DEFAULT_MIX,
  PLANNER_DEFAULT_MONTHLY_PHP,
  PLANNER_MAX_MONTHLY_PHP,
  PLANNER_MAX_YEARS,
  PLANNER_MIN_MONTHLY_PHP,
  PLANNER_MIX_MAX,
  PLANNER_MIX_MIN,
} from "@/lib/planner/constants";
import { formatPhp, formatSignedPct, yearsBefore } from "@/lib/planner/format";
import { REBALANCE_BAND_POINTS, type MixResult } from "@/lib/planner/mix-simulate";
import type { PlannerMixResponse } from "@/lib/planner/types";
import { cn } from "@/lib/utils";

type Row = { key: number; ticker: string; weight: string };

/** More than a week after the requested start means a stock in the mix
 * listed (or has data) later — not just a weekend or holiday. */
function startedLate(requested: string, actual: string): boolean {
  return Date.parse(actual) - Date.parse(requested) > 7 * 86_400_000;
}

const YEAR_OPTIONS = Array.from({ length: PLANNER_MAX_YEARS }, (_, i) => i + 1);

/** Checks the mix the way the API will: 2–5 distinct stocks, whole-number
 * weights that add up to 100. Returns the query value or a reason. */
function mixQuery(rows: Row[]): { ok: true; value: string } | { ok: false; reason: string } {
  if (rows.some((r) => !r.ticker)) return { ok: false, reason: "Pick a stock for every row." };
  if (new Set(rows.map((r) => r.ticker)).size !== rows.length) {
    return { ok: false, reason: "Each stock can appear once." };
  }
  const weights = rows.map((r) => Number(r.weight));
  if (weights.some((w) => !Number.isInteger(w) || w < 1 || w > 100)) {
    return { ok: false, reason: "Each share must be a whole number from 1 to 100." };
  }
  const total = weights.reduce((s, w) => s + w, 0);
  if (total !== 100) return { ok: false, reason: `Shares add up to ${total}%, not 100%.` };
  return { ok: true, value: rows.map((r) => `${r.ticker}:${r.weight}`).join(",") };
}

function StrategyCard({
  title,
  description,
  result,
  best,
}: {
  title: string;
  description: string;
  result: MixResult;
  /** The highest after-sale value of the strategies shown. */
  best: number;
}) {
  const gain = result.valueAfterSale - result.invested;
  const better = result.valueAfterSale >= best;
  return (
    <div className={cn("space-y-3 rounded-lg border p-4", better && "border-primary")}>
      <div>
        <div className="font-medium">
          {title}
          {better ? <span className="ml-2 text-xs font-normal text-primary">came out ahead</span> : null}
        </div>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">If sold today</dt>
        <dd className="text-right font-semibold tabular-nums">{formatPhp(result.valueAfterSale)}</dd>
        <dt className="text-muted-foreground">Gain after all costs</dt>
        <dd className={cn("text-right tabular-nums", gain >= 0 ? "text-trend-up" : "text-trend-down")}>
          {gain >= 0 ? "+" : "−"}
          {formatPhp(Math.abs(gain))} ({formatSignedPct(result.gainPct)})
        </dd>
        <dt className="text-muted-foreground">Buying fees</dt>
        <dd className="text-right tabular-nums">
          {formatPhp(result.feesPaid)}{" "}
          <span className="text-muted-foreground">({result.feesPct.toFixed(2)}% of money in)</span>
        </dd>
        <dt className="text-muted-foreground">Buys made</dt>
        <dd className="text-right tabular-nums">{result.buys}</dd>
        {result.mode === "rebalance" ? (
          <>
            <dt className="text-muted-foreground">Rebalancing sales</dt>
            <dd className="text-right tabular-nums">
              {result.sells}
              {result.sells > 0 ? (
                <span className="text-muted-foreground"> ({formatPhp(result.sellCosts)} fees and tax)</span>
              ) : null}
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Dividends (after tax)</dt>
        <dd className="text-right tabular-nums">{formatPhp(result.dividendsReceived)}</dd>
      </dl>
      {result.mode === "rebalance" && result.sells === 0 ? (
        <p className="text-xs text-muted-foreground">
          Nothing drifted more than {REBALANCE_BAND_POINTS} points over its target, so it never
          sold — the same as splitting every month.
        </p>
      ) : null}
    </div>
  );
}

export function PlannerMix() {
  const [rows, setRows] = useState<Row[]>(() =>
    PLANNER_DEFAULT_MIX.map((m, i) => ({ key: i, ticker: m.ticker, weight: String(m.weight) })),
  );
  const [nextKey, setNextKey] = useState(PLANNER_DEFAULT_MIX.length);
  const [monthlyInput, setMonthlyInput] = useState(String(PLANNER_DEFAULT_MONTHLY_PHP));
  const [years, setYears] = useState(3);
  const [reinvest, setReinvest] = useState(true);
  const [result, setResult] = useState<{ key: string; data?: PlannerMixResponse; error?: string } | null>(null);

  const monthly = Number(monthlyInput);
  const monthlyValid =
    Number.isInteger(monthly) && monthly >= PLANNER_MIN_MONTHLY_PHP && monthly <= PLANNER_MAX_MONTHLY_PHP;
  const start = useMemo(() => yearsBefore(manilaToday(), years), [years]);
  const mix = mixQuery(rows);
  const total = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const requestKey =
    mix.ok && monthlyValid
      ? new URLSearchParams({ holdings: mix.value, monthly: String(monthly), start, reinvest: String(reinvest) }).toString()
      : null;
  const loading = requestKey !== null && result?.key !== requestKey;

  useEffect(() => {
    if (requestKey === null) return;
    const controller = new AbortController();
    fetch(`/api/planner/mix?${requestKey}`, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json()) as PlannerMixResponse | { error: string };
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

  function update(key: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  const data = result?.data;
  const best =
    data?.available && data.split
      ? Math.max(data.split.valueAfterSale, data.laggard.valueAfterSale, data.rebalance.valueAfterSale)
      : 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Your mix</CardTitle>
          <CardDescription className="mt-1">
            Split one monthly amount across {PLANNER_MIX_MIN}–{PLANNER_MIX_MAX} stocks or ETFs, each
            with a target share.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">Stocks and target shares</legend>
            {rows.map((r, i) => (
              <div key={r.key} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <TickerCombobox
                    value={r.ticker}
                    onSelect={(ticker) => update(r.key, { ticker })}
                    triggerId={`mix-ticker-${r.key}`}
                    className="h-10"
                  />
                </div>
                <div className="relative w-24">
                  <Input
                    aria-label={`Share of stock ${i + 1}, percent`}
                    inputMode="numeric"
                    value={r.weight}
                    onChange={(e) => update(r.key, { weight: e.target.value.replace(/[^\d]/g, "").slice(0, 3) })}
                    className="h-10 pr-7 text-right"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-muted-foreground">
                    %
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove stock ${i + 1}`}
                  disabled={rows.length <= PLANNER_MIX_MIN}
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                >
                  <X className="h-4 w-4" aria-hidden />
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rows.length >= PLANNER_MIX_MAX}
                onClick={() => {
                  setRows((rs) => [...rs, { key: nextKey, ticker: "", weight: "" }]);
                  setNextKey((k) => k + 1);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden />
                Add a stock
              </Button>
              <span
                aria-live="polite"
                className={cn("text-sm tabular-nums", total === 100 ? "text-muted-foreground" : "text-destructive")}
              >
                Total {total}%
              </span>
            </div>
            {!mix.ok ? <p className="text-sm text-destructive">{mix.reason}</p> : null}
          </fieldset>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="mix-monthly">Every month (₱)</Label>
              <Input
                id="mix-monthly"
                inputMode="numeric"
                value={monthlyInput}
                onChange={(e) => setMonthlyInput(e.target.value.replace(/[^\d]/g, ""))}
                aria-invalid={!monthlyValid}
                aria-describedby="mix-monthly-hint"
                className="h-10"
              />
              <p id="mix-monthly-hint" className={cn("text-xs", monthlyValid ? "text-muted-foreground" : "text-destructive")}>
                {formatPhp(PLANNER_MIN_MONTHLY_PHP)} to {formatPhp(PLANNER_MAX_MONTHLY_PHP)}.
              </p>
            </div>
            <div className="flex items-center gap-3 self-center">
              <Switch id="mix-reinvest" checked={reinvest} onCheckedChange={(c) => setReinvest(c)} />
              <Label htmlFor="mix-reinvest">Reinvest dividends</Label>
            </div>
            <div className="space-y-2 md:col-span-2">
              <span className="text-sm font-medium" id="mix-years-label">
                Starting
              </span>
              <div role="group" aria-labelledby="mix-years-label" className="flex flex-wrap gap-2">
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
          </div>
        </CardContent>
      </Card>

      {result?.error ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-destructive">
          Couldn&apos;t run the plan: {result.error}
        </div>
      ) : !data ? (
        requestKey ? <div className="h-96 animate-pulse rounded-lg border bg-muted/30" /> : null
      ) : !data.available ? (
        <div className="flex h-32 items-center justify-center rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          The planner needs years of live price history, which isn&apos;t available in this deployment.
        </div>
      ) : data.split === null ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {data.reason}
        </div>
      ) : (
        <div className={cn("space-y-6", loading && "opacity-60 transition-opacity")} aria-busy={loading}>
          <Card>
            <CardHeader>
              <CardTitle>Three ways to buy the same mix</CardTitle>
              <CardDescription className="mt-1">
                {formatPhp(monthly)} a month, {data.split.months} months from {data.split.startDate} to{" "}
                {data.split.endDate}
                {startedLate(start, data.split.startDate) ? " (when every stock in the mix has prices)" : ""}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 lg:grid-cols-3">
                <StrategyCard
                  title="Split every month"
                  description="Each stock gets its share of every month's money: one buy per stock, each paying at least the ₱20 minimum commission."
                  result={data.split}
                  best={best}
                />
                <StrategyCard
                  title="Top up the laggard"
                  description="The whole month goes to the stock furthest below its target share: one buy a month, and the mix rebalances without selling."
                  result={data.laggard}
                  best={best}
                />
                <StrategyCard
                  title="Split + yearly rebalance"
                  description={`Split every month, and once a year sell whatever is more than ${REBALANCE_BAND_POINTS} points over its target, moving the money to the stocks below theirs.`}
                  result={data.rebalance}
                  best={best}
                />
              </div>
              {data.benchmark ? (
                <p className="text-sm">
                  <span className="text-muted-foreground">
                    The same {formatPhp(monthly)} a month all in {data.benchmark.ticker} (tracks the PSEi):{" "}
                  </span>
                  <span className="font-medium tabular-nums">{formatPhp(data.benchmark.plan.valueAfterSale)}</span>{" "}
                  <span className="text-muted-foreground tabular-nums">({formatSignedPct(data.benchmark.plan.gainPct)})</span>
                </p>
              ) : null}

              <PlannerMixChart
                split={data.split.series}
                laggard={data.laggard.series}
                rebalance={data.rebalance.series}
                benchmark={data.benchmark?.plan.series ?? null}
                benchmarkLabel={data.benchmark?.ticker ?? null}
              />

              <Table>
                <TableCaption className="text-left">
                  Where each way of buying ended up, as a share of the stocks held.
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Stock</TableHead>
                    <TableHead className="text-right">Target</TableHead>
                    <TableHead className="text-right">Split every month</TableHead>
                    <TableHead className="text-right">Top up the laggard</TableHead>
                    <TableHead className="text-right">Split + yearly rebalance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.split.holdings.map((h) => {
                    const l = data.laggard.holdings.find((x) => x.ticker === h.ticker)!;
                    const rb = data.rebalance.holdings.find((x) => x.ticker === h.ticker)!;
                    return (
                      <TableRow key={h.ticker}>
                        <TableCell className="font-medium">{tickerToSymbol(h.ticker)}</TableCell>
                        <TableCell className="text-right tabular-nums">{h.targetWeight}%</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {h.finalWeight.toFixed(0)}%
                          <span className="block text-xs text-muted-foreground">{h.buys} buys</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {l.finalWeight.toFixed(0)}%
                          <span className="block text-xs text-muted-foreground">{l.buys} buys</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {rb.finalWeight.toFixed(0)}%
                          <span className="block text-xs text-muted-foreground">
                            {rb.buys} buys{rb.sells > 0 ? ` · ${rb.sells} sold` : ""}
                          </span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <div className="space-y-1 text-xs text-muted-foreground">
            {data.dividendDataFrom && data.split.startDate < data.dividendDataFrom ? (
              <p className="font-medium text-foreground">
                Dividends before {data.dividendDataFrom}
                {" "}aren&apos;t in our data, so returns before then are understated.
              </p>
            ) : null}
            <p>
              Whole board lots only; cash that can&apos;t buy a lot waits for next month. Fees:
              0.25% commission (₱20 minimum) + 12% VAT, plus PSE and clearing fees; selling adds
              0.1% tax. With a small monthly amount split many ways, the ₱20 minimum can cost more
              than 0.25% of each buy — that&apos;s the gap between splitting and topping up.
              Rebalancing sells in whole board lots and pays selling fees and the 0.1% tax each
              time; whether that pays depends on whether the stock that ran ahead keeps running.
              Past results don&apos;t predict future ones. Educational only, not financial advice.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
