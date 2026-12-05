import type { Metadata } from "next";

import { PlannerContent } from "@/components/planner/planner-content";
import { APP_PAGE_CLASS } from "@/lib/layout";

export const metadata: Metadata = {
  title: "Cost-Averaging Planner",
};

export default function PlannerPage() {
  return (
    <div className={APP_PAGE_CLASS}>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Cost-Averaging Planner</h1>
        <p className="mt-1 text-muted-foreground">
          See what putting the same pesos into a stock every month would have done — after
          real fees, board lots and dividends.
        </p>
      </div>
      <PlannerContent />
    </div>
  );
}
