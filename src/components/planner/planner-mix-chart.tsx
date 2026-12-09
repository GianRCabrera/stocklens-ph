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
import type { MixPoint } from "@/lib/planner/mix-simulate";
import type { PlanPoint } from "@/lib/planner/simulate";
import { formatPhp } from "@/lib/planner/format";

const axisPhp = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

type Row = {
  date: string;
  invested: number;
  split?: number;
  laggard?: number;
  rebalance?: number;
  benchmark?: number;
};

/** The three ways of buying the mix and the FMETF-only plan, matched by
 * date. The mix modes share one calendar; FMETF's buy days can differ by
 * a day, so its line is drawn through gaps. */
function merge(
  split: MixPoint[],
  laggard: MixPoint[],
  rebalance: MixPoint[],
  benchmark: PlanPoint[] | null,
): Row[] {
  const rows = new Map<string, Row>();
  for (const p of split) rows.set(p.date, { date: p.date, invested: Math.round(p.invested), split: Math.round(p.value) });
  for (const p of laggard) {
    const row = rows.get(p.date) ?? { date: p.date, invested: Math.round(p.invested) };
    row.laggard = Math.round(p.value);
    rows.set(p.date, row);
  }
  for (const p of rebalance) {
    const row = rows.get(p.date) ?? { date: p.date, invested: Math.round(p.invested) };
    row.rebalance = Math.round(p.value);
    rows.set(p.date, row);
  }
  for (const p of benchmark ?? []) {
    const row = rows.get(p.date);
    if (row) row.benchmark = Math.round(p.value);
  }
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function PlannerMixChart({
  split,
  laggard,
  rebalance,
  benchmark,
  benchmarkLabel,
}: {
  split: MixPoint[];
  laggard: MixPoint[];
  rebalance: MixPoint[];
  benchmark: PlanPoint[] | null;
  benchmarkLabel: string | null;
}) {
  const mounted = useIsClient();
  const data = merge(split, laggard, rebalance, benchmark);

  return (
    <div
      className="h-80 min-h-[240px] w-full min-w-0"
      role="img"
      aria-label={`Value of the mix over time, bought by splitting every month, by topping up the laggard and by splitting with a yearly rebalance, versus money invested${benchmarkLabel ? ` and the same plan in ${benchmarkLabel}` : ""}`}
    >
      {mounted ? (
        <ResponsiveContainer width="100%" height={320} minWidth={0} minHeight={240} initialDimension={{ width: 400, height: 320 }}>
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
            <XAxis dataKey="date" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={32} tickFormatter={(d: string) => d.slice(0, 7)} />
            <YAxis tick={{ fontSize: 12 }} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => axisPhp.format(Number(v))} />
            <Tooltip formatter={(v, name) => [formatPhp(Number(v)), name]} labelClassName="font-medium" contentStyle={{ borderRadius: 8 }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Line type="stepAfter" dataKey="invested" name="Money put in" stroke="var(--muted-foreground)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} />
            <Line type="linear" dataKey="split" name="Split every month" stroke="var(--primary)" strokeWidth={2.5} dot={false} />
            <Line type="linear" dataKey="laggard" name="Top up the laggard" stroke="var(--chart-2)" strokeWidth={2.5} dot={false} />
            <Line type="linear" dataKey="rebalance" name="Split + yearly rebalance" stroke="var(--chart-4)" strokeWidth={2} strokeDasharray="6 3" dot={false} />
            {benchmarkLabel ? (
              <Line type="linear" dataKey="benchmark" name={`All in ${benchmarkLabel}`} stroke="var(--chart-1)" strokeWidth={2} dot={false} connectNulls />
            ) : null}
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <div className="h-full animate-pulse rounded-lg bg-muted/30" />
      )}
    </div>
  );
}
