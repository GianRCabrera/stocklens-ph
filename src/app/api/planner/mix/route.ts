import { NextResponse } from "next/server";
import { z } from "zod";

import { checkRateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { isDbMarketEnabled } from "@/lib/db/config";
import { getDailyBars } from "@/lib/market/bars-repository";
import {
  getCashDividends,
  getDividendCoverageStart,
} from "@/lib/market/dividends-repository";
import {
  PLANNER_BENCHMARK_TICKER,
  PLANNER_MAX_MONTHLY_PHP,
  PLANNER_MIN_MONTHLY_PHP,
  PLANNER_MIX_MAX,
  PLANNER_MIX_MIN,
} from "@/lib/planner/constants";
import { simulateMix, type MixHoldingInput } from "@/lib/planner/mix-simulate";
import { simulateCostAveraging } from "@/lib/planner/simulate";
import type { PlannerMixResponse } from "@/lib/planner/types";
import { tickerSymbolSchema } from "@/lib/validation/ticker";

/** "FMETF.PS:50,BDO.PS:25,AREIT.PS:25" */
const holdingsSchema = z
  .string()
  .transform((s) =>
    s
      .split(",")
      .filter(Boolean)
      .map((part) => {
        const [ticker = "", weight = ""] = part.split(":");
        return { ticker, weight: Number(weight) };
      }),
  )
  .pipe(
    z
      .array(z.object({ ticker: tickerSymbolSchema, weight: z.number().int().min(1).max(100) }))
      .min(PLANNER_MIX_MIN, `Pick at least ${PLANNER_MIX_MIN} stocks`)
      .max(PLANNER_MIX_MAX, `Pick at most ${PLANNER_MIX_MAX} stocks`),
  )
  .refine((hs) => new Set(hs.map((h) => h.ticker)).size === hs.length, "Each stock can appear once")
  .refine((hs) => hs.reduce((s, h) => s + h.weight, 0) === 100, "Weights must add up to 100%");

const querySchema = z.object({
  holdings: holdingsSchema,
  monthly: z.coerce.number().int().min(PLANNER_MIN_MONTHLY_PHP).max(PLANNER_MAX_MONTHLY_PHP),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "start must be YYYY-MM-DD"),
  reinvest: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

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

  if (!isDbMarketEnabled()) {
    return NextResponse.json<PlannerMixResponse>(
      { available: false, reason: "static" },
      { headers: rateLimitHeaders(limit) },
    );
  }

  const { holdings, monthly, start, reinvest } = parsed.data;
  const tickers = [...new Set([...holdings.map((h) => h.ticker), PLANNER_BENCHMARK_TICKER])];
  const [series, dividendDataFrom] = await Promise.all([
    Promise.all(
      tickers.map(async (t) => {
        const [bars, dividends] = await Promise.all([getDailyBars(t, "5y"), getCashDividends(t)]);
        return [t, { bars: bars.map((b) => ({ tradeDate: b.tradeDate, close: b.close })), dividends }] as const;
      }),
    ),
    getDividendCoverageStart(),
  ]);
  const data = new Map(series);

  const mix: MixHoldingInput[] = holdings.map((h) => ({ ...h, ...data.get(h.ticker)! }));
  const input = { holdings: mix, monthlyPhp: monthly, startDate: start, reinvestDividends: reinvest };
  const split = simulateMix(input, "split");
  const laggard = simulateMix(input, "laggard");
  const rebalance = simulateMix(input, "rebalance");

  if (!split || !laggard || !rebalance) {
    return NextResponse.json<PlannerMixResponse>(
      { available: true, split: null, reason: "One of the stocks has no price history from that start date." },
      { headers: rateLimitHeaders(limit) },
    );
  }

  // Same dates as the mix, which starts when its newest stock does.
  const fmetf = data.get(PLANNER_BENCHMARK_TICKER)!;
  const benchmarkPlan = simulateCostAveraging({
    bars: fmetf.bars.filter((b) => b.tradeDate <= split.endDate),
    dividends: fmetf.dividends,
    monthlyPhp: monthly,
    startDate: split.startDate,
    reinvestDividends: reinvest,
  });

  return NextResponse.json<PlannerMixResponse>(
    {
      available: true,
      split,
      laggard,
      rebalance,
      benchmark: benchmarkPlan ? { ticker: PLANNER_BENCHMARK_TICKER, plan: benchmarkPlan } : null,
      dividendDataFrom,
    },
    { headers: rateLimitHeaders(limit) },
  );
}
