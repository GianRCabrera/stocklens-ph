import { NextResponse } from "next/server";
import { z } from "zod";

import { checkRateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { isDbMarketEnabled } from "@/lib/db/config";
import { dividendWithholdingRate } from "@/lib/market/pse-fees";
import { getDailyBars } from "@/lib/market/bars-repository";
import {
  getCashDividends,
  getDividendCoverageStart,
} from "@/lib/market/dividends-repository";
import {
  PLANNER_BENCHMARK_TICKER,
  PLANNER_MAX_MONTHLY_PHP,
  PLANNER_MIN_MONTHLY_PHP,
} from "@/lib/planner/constants";
import {
  simulateCostAveraging,
  simulateLumpSum,
  type PlanInput,
} from "@/lib/planner/simulate";
import type { PlannerResponse } from "@/lib/planner/types";
import { tickerSymbolSchema } from "@/lib/validation/ticker";


const querySchema = z.object({
  ticker: tickerSymbolSchema,
  monthly: z.coerce.number().int().min(PLANNER_MIN_MONTHLY_PHP).max(PLANNER_MAX_MONTHLY_PHP),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "start must be YYYY-MM-DD"),
  reinvest: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

async function planFor(ticker: string, monthlyPhp: number, start: string, reinvest: boolean) {
  const [bars, dividends] = await Promise.all([
    getDailyBars(ticker, "5y"),
    getCashDividends(ticker),
  ]);
  const input: PlanInput = {
    bars: bars.map((b) => ({ tradeDate: b.tradeDate, close: b.close })),
    dividends,
    monthlyPhp,
    startDate: start,
    reinvestDividends: reinvest,
    withholdingRate: dividendWithholdingRate(ticker),
  };
  const plan = simulateCostAveraging(input);
  const lumpSum = plan ? simulateLumpSum(input, plan.invested) : null;
  return { plan, lumpSum, earliestDate: bars[0]?.tradeDate ?? null };
}

export async function GET(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anonymous";
  const limit = await checkRateLimit(`planner:${ip}`);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: rateLimitHeaders(limit) },
    );
  }

  const parsed = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400, headers: rateLimitHeaders(limit) },
    );
  }

  // Needs years of daily bars and dividend history, which only the
  // database has — static deploys carry a single latest-quote snapshot.
  if (!isDbMarketEnabled()) {
    return NextResponse.json<PlannerResponse>(
      { available: false, reason: "static" },
      { headers: rateLimitHeaders(limit) },
    );
  }

  const { ticker, monthly, start, reinvest } = parsed.data;
  const [subject, benchmark, dividendDataFrom] = await Promise.all([
    planFor(ticker, monthly, start, reinvest),
    ticker === PLANNER_BENCHMARK_TICKER
      ? Promise.resolve(null)
      : planFor(PLANNER_BENCHMARK_TICKER, monthly, start, reinvest),
    getDividendCoverageStart(),
  ]);

  if (!subject.plan) {
    return NextResponse.json<PlannerResponse>(
      {
        available: true,
        ticker,
        plan: null,
        reason: "no price data on or after the start date",
        earliestDate: subject.earliestDate,
      },
      { headers: rateLimitHeaders(limit) },
    );
  }

  return NextResponse.json<PlannerResponse>(
    {
      available: true,
      ticker,
      plan: subject.plan,
      lumpSum: subject.lumpSum,
      earliestDate: subject.earliestDate,
      benchmark: benchmark?.plan
        ? { ticker: PLANNER_BENCHMARK_TICKER, plan: benchmark.plan }
        : null,
      dividendDataFrom,
    },
    { headers: rateLimitHeaders(limit) },
  );
}
