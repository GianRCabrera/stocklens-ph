import type { GoalResult } from "@/lib/planner/goal";
import type { MixResult } from "@/lib/planner/mix-simulate";
import type { PlanResult } from "@/lib/planner/simulate";

export type PlannerResponse =
  | { available: false; reason: "static" }
  | {
      available: true;
      ticker: string;
      plan: null;
      reason: string;
      earliestDate: string | null;
    }
  | {
      available: true;
      ticker: string;
      plan: PlanResult;
      lumpSum: PlanResult | null;
      earliestDate: string | null;
      benchmark: { ticker: string; plan: PlanResult } | null;
      /** Earliest dividend ex-date held for any stock; dividends before this
       * aren't in the data, so returns before it are understated. */
      dividendDataFrom: string | null;
    };

export type PlannerMixResponse =
  | { available: false; reason: "static" }
  | { available: true; split: null; reason: string }
  | {
      available: true;
      split: MixResult;
      laggard: MixResult;
      /** Split, plus a yearly sale of whatever drifted over target. */
      rebalance: MixResult;
      /** The same monthly amount, all in FMETF, over the same dates. */
      benchmark: { ticker: string; plan: PlanResult } | null;
      dividendDataFrom: string | null;
    };

export type PlannerGoalResponse =
  | { available: false; reason: "static" }
  | { available: true; ticker: string; result: null; reason: string }
  | { available: true; ticker: string; result: GoalResult };
