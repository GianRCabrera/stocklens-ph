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
