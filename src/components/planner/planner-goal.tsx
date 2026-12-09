"use client";

import { useEffect, useState } from "react";

import { TickerCombobox } from "@/components/shared/ticker-combobox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tickerToSymbol } from "@/lib/market/symbol";
import {
  PLANNER_BENCHMARK_TICKER,
  PLANNER_GOAL_DEFAULT,
  PLANNER_GOAL_MAX_PHP,
  PLANNER_GOAL_MAX_YEARS,
  PLANNER_GOAL_MIN_TARGET_PHP,
} from "@/lib/planner/constants";
import { formatPhp } from "@/lib/planner/format";
import type { GoalResult, GoalScenarioKey } from "@/lib/planner/goal";
import type { PlannerGoalResponse } from "@/lib/planner/types";
import { cn } from "@/lib/utils";

const SCENARIO_LABEL: Record<GoalScenarioKey, { title: string; sub: string }> = {
  weak: { title: "If returns are weak", sub: "like its worse quarter of stretches" },
  typical: { title: "If returns are typical", sub: "like its middle stretch" },
  strong: { title: "If returns are strong", sub: "like its better quarter of stretches" },
};

function digitsOnly(v: string): string {
  return v.replace(/[^\d]/g, "").replace(/^0+(?=\d)/, "");
}

/** "1000000" → "1,000,000" for display; the state keeps plain digits. */
function withCommas(digits: string): string {
  return digits ? Number(digits).toLocaleString("en-PH") : "";
}

function pct(v: number): string {
  return `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
}

function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-PH", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function Results({
  result,
  ticker,
  target,
  years,
  initial,
}: {
  result: GoalResult;
  ticker: string;
  target: number;
  years: number;
  initial: number;
}) {
  const months = years * 12;
  const savingOnly = Math.ceil((target - initial) / months);
  const symbol = tickerToSymbol(ticker);
  const weak = result.scenarios[0]!;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {result.scenarios.map((s) => (
          <div
            key={s.key}
            className={cn("rounded-lg border p-4", s.key === "typical" && "border-primary/40 bg-primary/5")}
          >
            <p className="text-sm font-medium">{SCENARIO_LABEL[s.key].title}</p>
            <p className="text-xs text-muted-foreground">
              {pct(s.annualReturnPct)} a year, {SCENARIO_LABEL[s.key].sub}
            </p>
            <p className="mt-3 text-2xl font-semibold tabular-nums">
              {s.monthlyPhp === 0 ? "Nothing more" : formatPhp(s.monthlyPhp)}
            </p>
            <p className="text-xs text-muted-foreground">
              {s.monthlyPhp === 0
                ? `${formatPhp(initial)} already gets there`
                : `a month · ${formatPhp(s.totalPutInPhp)} put in over ${years} year${years === 1 ? "" : "s"}`}
            </p>
          </div>
        ))}
      </div>

      <p className="text-sm">
        For comparison, saving {formatPhp(savingOnly)} a month with no return at all reaches{" "}
        {formatPhp(target)}.
        {weak.annualReturnPct < 0
          ? ` In its weak stretches ${symbol} lost money, so investing would have needed more than saving.`
          : ""}
      </p>

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>
          Returns come from {symbol}&apos;s price over every {result.windowYears}-year stretch
          starting between {longDate(result.from)} and {longDate(result.to)} ({result.samples.toLocaleString()}{" "}
          of them, overlapping), annualized,{" "}
          {result.dividendYieldPct > 0
            ? `plus the ${result.dividendYieldPct.toFixed(1)}% dividend yield it pays now after tax.`
            : "with no dividends added (it paid none in the past year)."} Our price history covers about five years, so a{" "}
          {years}-year goal is judged on shorter stretches.
        </p>
        <p>
          Monthly amounts include buying fees, not board-lot rounding or selling costs at the
          end. Past returns don&apos;t predict future ones; use this to see the range, not to pick a
          number. Educational only, not financial advice.
        </p>
      </div>
    </div>
  );
}

/** "₱X by year Y — how much a month?", answered as a range from the
 * stock's own history. */
export function PlannerGoal() {
  const [ticker, setTicker] = useState(PLANNER_BENCHMARK_TICKER);
  const [targetInput, setTargetInput] = useState(String(PLANNER_GOAL_DEFAULT.targetPhp));
  const [yearsInput, setYearsInput] = useState(String(PLANNER_GOAL_DEFAULT.years));
  const [initialInput, setInitialInput] = useState(String(PLANNER_GOAL_DEFAULT.initialPhp));
  const [response, setResponse] = useState<{ key: string; data?: PlannerGoalResponse; error?: string } | null>(null);

  const target = Number(targetInput);
  const years = Number(yearsInput);
  const initial = Number(initialInput || "0");

  let problem: string | null = null;
  if (!(target >= PLANNER_GOAL_MIN_TARGET_PHP && target <= PLANNER_GOAL_MAX_PHP)) {
    problem = `Set a goal between ${formatPhp(PLANNER_GOAL_MIN_TARGET_PHP)} and ${formatPhp(PLANNER_GOAL_MAX_PHP)}.`;
  } else if (!(Number.isInteger(years) && years >= 1 && years <= PLANNER_GOAL_MAX_YEARS)) {
    problem = `Years must be between 1 and ${PLANNER_GOAL_MAX_YEARS}.`;
  } else if (initial >= target) {
    problem = "You already have the goal amount.";
  }

  const requestKey = problem
    ? null
    : new URLSearchParams({
        ticker,
        target: String(target),
        years: String(years),
        initial: String(initial),
      }).toString();
  const loading = requestKey !== null && response?.key !== requestKey;

  useEffect(() => {
    if (requestKey === null) return;
    const controller = new AbortController();
    // Brief pause so typing an amount doesn't send a request per keystroke.
    const id = setTimeout(() => {
      fetch(`/api/planner/goal?${requestKey}`, { signal: controller.signal })
        .then(async (res) => {
          const body = (await res.json()) as PlannerGoalResponse | { error: string };
          if (!res.ok || "error" in body) {
            throw new Error("error" in body ? body.error : `Request failed (${res.status})`);
          }
          setResponse({ key: requestKey, data: body });
        })
        .catch((err: Error) => {
          if (err.name !== "AbortError") setResponse({ key: requestKey, error: err.message });
        });
    }, 300);
    return () => {
      clearTimeout(id);
      controller.abort();
    };
  }, [requestKey]);

  const data = response?.data;
  // The inputs the shown answer was worked out for (the form may have
  // moved on while the next one loads).
  const shown = new URLSearchParams(response?.key ?? "");
  const shownTarget = Number(shown.get("target"));
  const shownYears = Number(shown.get("years"));
  const shownInitial = Number(shown.get("initial"));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Your goal</CardTitle>
          <CardDescription className="mt-1">
            How much a month to reach an amount by a date, if returns are like this stock&apos;s
            past: in weak, typical and strong stretches.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="goal-ticker">Invest in</Label>
              <TickerCombobox value={ticker} onSelect={setTicker} triggerId="goal-ticker" className="h-10" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="goal-target">Goal (₱)</Label>
              <Input
                id="goal-target"
                inputMode="numeric"
                value={withCommas(targetInput)}
                onChange={(e) => setTargetInput(digitsOnly(e.target.value))}
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="goal-years">In how many years</Label>
              <Input
                id="goal-years"
                inputMode="numeric"
                value={yearsInput}
                onChange={(e) => setYearsInput(digitsOnly(e.target.value))}
                className="h-10"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="goal-initial">Already invested (₱)</Label>
              <Input
                id="goal-initial"
                inputMode="numeric"
                value={withCommas(initialInput)}
                onChange={(e) => setInitialInput(digitsOnly(e.target.value))}
                className="h-10"
              />
            </div>
          </div>
          {problem ? (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {problem}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {response?.error ? (
        <p role="alert" className="text-sm text-destructive">
          Couldn&apos;t work it out: {response.error}
        </p>
      ) : null}

      {data && !data.available ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          The goal planner needs years of live price history, which isn&apos;t available in this
          deployment.
        </p>
      ) : null}

      {data?.available ? (
        <Card className={cn(loading && "opacity-60 transition-opacity")} aria-busy={loading}>
          <CardHeader>
            <CardTitle>
              {formatPhp(shownTarget)} in {shownYears} year{shownYears === 1 ? "" : "s"} with{" "}
              {tickerToSymbol(data.ticker)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {data.result ? (
              <Results
                result={data.result}
                ticker={data.ticker}
                target={shownTarget}
                years={shownYears}
                initial={shownInitial}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{data.reason}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {!data && !response?.error && !problem ? (
        <div className="h-40 animate-pulse rounded-lg border bg-muted/30" aria-busy />
      ) : null}
    </div>
  );
}
