import type { Metadata } from "next";
import Link from "next/link";

import { PlannerContent } from "@/components/planner/planner-content";
import { PlannerGoal } from "@/components/planner/planner-goal";
import { PlannerMix } from "@/components/planner/planner-mix";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SUPPORTED_TICKERS } from "@/lib/constants/tickers";
import { APP_PAGE_CLASS } from "@/lib/layout";

export const metadata: Metadata = {
  title: "Cost-Averaging Planner",
};

type PlannerPageProps = { searchParams: Promise<{ ticker?: string; mode?: string }> };

/** `?ticker=TEL` (or TEL.PS) opens the planner on that stock — the
 * dividend page links here. Unknown tickers fall back to the default. */
function resolveTicker(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const upper = raw.toUpperCase();
  const ticker = upper.endsWith(".PS") ? upper : `${upper}.PS`;
  return SUPPORTED_TICKERS.some((t) => t.ticker === ticker) ? ticker : undefined;
}

export default async function PlannerPage({ searchParams }: PlannerPageProps) {
  const { ticker, mode } = await searchParams;
  return (
    <div className={APP_PAGE_CLASS}>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Cost-Averaging Planner</h1>
        <p className="mt-1 text-muted-foreground">
          See what putting the same pesos into a stock — or a mix of them — every month would
          have done, after real fees, board lots and dividends — or what a savings goal needs
          each month.{" "}
          <Link href="/dividends" className="text-primary hover:underline">
            Looking for income? See dividend payers.
          </Link>
        </p>
      </div>
      <Tabs
        defaultValue={mode === "mix" || mode === "goal" ? mode : "single"}
        className="space-y-4"
      >
        <TabsList>
          <TabsTrigger value="single">One stock</TabsTrigger>
          <TabsTrigger value="mix">A mix</TabsTrigger>
          <TabsTrigger value="goal">A goal</TabsTrigger>
        </TabsList>
        <TabsContent value="single">
          {/* Keyed so following a ?ticker= link while on the page resets it. */}
          <PlannerContent key={ticker ?? ""} initialTicker={resolveTicker(ticker)} />
        </TabsContent>
        <TabsContent value="mix">
          <PlannerMix />
        </TabsContent>
        <TabsContent value="goal">
          <PlannerGoal />
        </TabsContent>
      </Tabs>
    </div>
  );
}
