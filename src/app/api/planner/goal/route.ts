import { NextResponse } from "next/server";
import { z } from "zod";

import { checkRateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { isDbMarketEnabled } from "@/lib/db/config";
import { getDailyBars } from "@/lib/market/bars-repository";
import { getCashDividends } from "@/lib/market/dividends-repository";
import {
  PLANNER_GOAL_MAX_PHP,
  PLANNER_GOAL_MAX_YEARS,
  PLANNER_GOAL_MIN_TARGET_PHP,
} from "@/lib/planner/constants";
import { planGoal } from "@/lib/planner/goal";
import type { PlannerGoalResponse } from "@/lib/planner/types";
import { tickerSymbolSchema } from "@/lib/validation/ticker";

const querySchema = z
  .object({
    ticker: tickerSymbolSchema,
    target: z.coerce.number().int().min(PLANNER_GOAL_MIN_TARGET_PHP).max(PLANNER_GOAL_MAX_PHP),
    years: z.coerce.number().int().min(1).max(PLANNER_GOAL_MAX_YEARS),
    initial: z.coerce.number().int().min(0).max(PLANNER_GOAL_MAX_PHP).default(0),
  })
  .refine((q) => q.initial < q.target, "You already have the goal amount");

/** Monthly amount to reach a peso goal, under the weaker, typical and
 * stronger returns in the stock's own price history. */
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
    return NextResponse.json<PlannerGoalResponse>(
      { available: false, reason: "static" },
      { headers: rateLimitHeaders(limit) },
    );
  }

  const { ticker, target, years, initial } = parsed.data;
  const [bars, dividends] = await Promise.all([getDailyBars(ticker, "5y"), getCashDividends(ticker)]);
  const result = planGoal({
    bars: bars.map((b) => ({ tradeDate: b.tradeDate, close: b.close })),
    dividends,
    ticker,
    targetPhp: target,
    initialPhp: initial,
    years,
  });

  return NextResponse.json<PlannerGoalResponse>(
    result
      ? { available: true, ticker, result }
      : {
          available: true,
          ticker,
          result: null,
          reason: "Not enough price history for this stock yet; it needs over a year of trading.",
        },
    { headers: rateLimitHeaders(limit) },
  );
}
