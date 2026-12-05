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
import type { PlanPoint } from "@/lib/planner/simulate";
import { formatPhp } from "@/lib/planner/format";

const axisPhp = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

type Row = { date: string; invested: number; value: number; benchmark?: number };

/** Monthly series: money put in vs what it was worth, and the same plan in
 * FMETF when available. Benchmark points are matched by date; months the
 * two calendars disagree on are simply left out of the benchmark line. */
function mergeSeries(series: PlanPoint[], benchmark: PlanPoint[] | null): Row[] {
  const bench = new Map((benchmark ?? []).map((p) => [p.date, p.value]));
  return series.map((p) => ({
    date: p.date,
    invested: Math.round(p.invested),
    value: Math.round(p.value),
    benchmark: bench.has(p.date) ? Math.round(bench.get(p.date)!) : undefined,
  }));
}

export function PlannerChart({
  series,
  benchmark,
  tickerLabel,
  benchmarkLabel,
}: {
  series: PlanPoint[];
  benchmark: PlanPoint[] | null;
  tickerLabel: string;
  benchmarkLabel: string | null;
}) {
  const mounted = useIsClient();
  const data = mergeSeries(series, benchmark);

  return (
    <div
      className="h-80 min-h-[240px] w-full min-w-0"
      role="img"
      aria-label={`Value of the cost-averaging plan in ${tickerLabel} over time, versus money invested${benchmarkLabel ? ` and the same plan in ${benchmarkLabel}` : ""}`}
    >
      {mounted ? (
        <ResponsiveContainer
          width="100%"
          height={320}
          minWidth={0}
          minHeight={240}
          initialDimension={{ width: 400, height: 320 }}
        >
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              minTickGap={32}
              tickFormatter={(d: string) => d.slice(0, 7)}
            />
            <YAxis
              tick={{ fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={64}
              tickFormatter={(v) => axisPhp.format(Number(v))}
            />
            <Tooltip
              formatter={(v, name) => [formatPhp(Number(v)), name]}
              labelClassName="font-medium"
              contentStyle={{ borderRadius: 8 }}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Line
              type="stepAfter"
              dataKey="invested"
              name="Money put in"
              stroke="var(--muted-foreground)"
              strokeDasharray="5 4"
              strokeWidth={1.5}
              dot={false}
            />
            <Line
              type="linear"
              dataKey="value"
              name={tickerLabel}
              stroke="var(--primary)"
              strokeWidth={2.5}
              dot={false}
            />
            {benchmarkLabel ? (
              <Line
                type="linear"
                dataKey="benchmark"
                name={`${benchmarkLabel} (same plan)`}
                stroke="var(--chart-1)"
                strokeWidth={2}
                dot={false}
                connectNulls
              />
            ) : null}
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <div className="h-full animate-pulse rounded-lg bg-muted/30" />
      )}
    </div>
  );
}
