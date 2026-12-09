"use client";

import dynamic from "next/dynamic";

/** Recharts is heavy and client-only; load it after the page renders. */
export const PortfolioHistoryChart = dynamic(
  () => import("./portfolio-history-chart").then((mod) => mod.PortfolioHistoryChart),
  {
    ssr: false,
    loading: () => <div className="h-72 animate-pulse rounded-lg border bg-muted/30" />,
  },
);
