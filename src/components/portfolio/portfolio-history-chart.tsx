"use client";

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useIsClient } from "@/lib/hooks/use-is-client";
import { formatPhp } from "@/lib/planner/format";
import type { HistoryPoint } from "@/lib/portfolio/history";

const axisPhp = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export function PortfolioHistoryChart({
  points,
  benchmarkLabel,
}: {
  points: HistoryPoint[];
  benchmarkLabel: string | null;
}) {
  const mounted = useIsClient();
  const data = points.map((p) => ({
    date: p.date,
    netInvested: Math.round(p.netInvested),
    value: Math.round(p.value),
    benchmark: p.benchmark == null ? undefined : Math.round(p.benchmark),
  }));

  return (
    <div
      className="h-72 min-h-[240px] w-full min-w-0"
      role="img"
      aria-label={`Your portfolio's value with dividends, week by week, against the money you put in${benchmarkLabel ? ` and the same money in ${benchmarkLabel}` : ""}`}
    >
      {mounted ? (
        <ResponsiveContainer width="100%" height={288} minWidth={0} minHeight={240} initialDimension={{ width: 400, height: 288 }}>
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
            <XAxis dataKey="date" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={32} tickFormatter={(d: string) => d.slice(0, 7)} />
            <YAxis tick={{ fontSize: 12 }} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => axisPhp.format(Number(v))} />
            <Tooltip formatter={(v, name) => [formatPhp(Number(v)), name]} labelClassName="font-medium" contentStyle={{ borderRadius: 8 }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Line type="stepAfter" dataKey="netInvested" name="Money in (net of sales)" stroke="var(--muted-foreground)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} />
            <Line type="linear" dataKey="value" name="Your stocks + dividends" stroke="var(--primary)" strokeWidth={2.5} dot={false} />
            {benchmarkLabel ? (
              <Line type="linear" dataKey="benchmark" name={`Same money in ${benchmarkLabel}`} stroke="var(--chart-1)" strokeWidth={2} dot={false} connectNulls />
            ) : null}
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <div className="h-full animate-pulse rounded-lg bg-muted/30" />
      )}
    </div>
  );
}
