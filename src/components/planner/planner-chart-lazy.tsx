"use client";

import dynamic from "next/dynamic";

/** Recharts is heavy and client-only; load it after the form renders. */
export const PlannerChart = dynamic(
  () => import("./planner-chart").then((mod) => mod.PlannerChart),
  {
    ssr: false,
    loading: () => <div className="h-80 animate-pulse rounded-lg border bg-muted/30" />,
  },
);

export const PlannerMixChart = dynamic(
  () => import("./planner-mix-chart").then((mod) => mod.PlannerMixChart),
  {
    ssr: false,
    loading: () => <div className="h-80 animate-pulse rounded-lg border bg-muted/30" />,
  },
);
