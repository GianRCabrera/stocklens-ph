import type { Metadata } from "next";
import { connection } from "next/server";

import { DividendsContent } from "@/components/dividends/dividends-content";
import { getDividendIncomeData } from "@/lib/dividends/income-service";
import { APP_PAGE_CLASS } from "@/lib/layout";
import { addMonths } from "@/lib/planner/simulate";
import { DEFAULT_MIN_LIQUID_VALUE_PHP } from "@/lib/signal/realistic-backtest";

export const metadata: Metadata = {
  title: "Dividend Income",
};

export default async function DividendsPage() {
  // Render per request: the page depends on today's date and the live DB
  // (the data itself is cached for an hour in getDividendIncomeData).
  await connection();
  const data = await getDividendIncomeData().catch(() => null);
  const partialYear =
    data?.coverageStart != null && data.coverageStart > addMonths(data.asOf, -12);

  return (
    <div className={APP_PAGE_CLASS}>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Dividend Income</h1>
        <p className="mt-1 text-muted-foreground">
          What PSE stocks actually paid shareholders over the past year — after the 10% tax,
          next to what their prices did.
        </p>
      </div>

      {data ? (
        <>
          <DividendsContent
            rows={data.rows}
            upcoming={data.upcoming}
            minLiquidValuePhp={DEFAULT_MIN_LIQUID_VALUE_PHP}
          />
          <div className="space-y-1 text-xs text-muted-foreground">
            {partialYear ? (
              <p className="font-medium text-foreground">
                Our dividend data starts {data.coverageStart}, less than a year ago, so some
                12-month totals are incomplete.
              </p>
            ) : null}
            <p>
              A high yield after a big price drop often means the market expects a cut, and a
              one-off special dividend inflates the past year — check the number of payments
              and the 1-year total return, not yield alone. Total return adds the dividends
              (after tax) to the price change. Income assumes whole board lots bought at
              today&apos;s price after fees. Cash dividends on common shares only; stock and
              property dividends and foreign-currency payouts aren&apos;t counted. Source: PSE
              EDGE, refreshed weekly. Educational only, not financial advice.
            </p>
          </div>
        </>
      ) : (
        <div className="flex h-32 items-center justify-center rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          Dividend history needs the live database, which isn&apos;t available in this
          deployment.
        </div>
      )}
    </div>
  );
}
