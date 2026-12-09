"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  YIELD_TRAP_DROP_PCT,
  annualIncomeFor,
  type IncomeRow,
  type UpcomingDividend,
} from "@/lib/dividends/income";
import { formatPhp, formatSignedPct } from "@/lib/planner/format";
import { cn } from "@/lib/utils";

const DEFAULT_AMOUNT_PHP = 100_000;
const MAX_AMOUNT_PHP = 100_000_000;
type SortKey = "yield" | "total";

/** Per-share peso amounts: dividends can be fractions of a centavo
 * (₱0.0491), prices can be ₱1,200. */
function perShare(value: number): string {
  const digits = value < 1 ? 4 : 2;
  return `₱${value.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
}

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function compactPhp(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(value);
}

function Signed({ value }: { value: number | null }) {
  if (value == null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={cn("tabular-nums", value >= 0 ? "text-trend-up" : "text-trend-down")}>
      {formatSignedPct(value)}
    </span>
  );
}

function TrapFlag({ row }: { row: IncomeRow }) {
  if (row.priceChange1yPct == null || row.priceChange1yPct > YIELD_TRAP_DROP_PCT) return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-trend-down">
      <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
      Price fell {Math.abs(row.priceChange1yPct).toFixed(0)}% — high yield may not last
    </span>
  );
}

function IncomeCell({ row, amount }: { row: IncomeRow; amount: number }) {
  const { shares, netIncomePhp } = annualIncomeFor(amount, row);
  if (shares === 0) {
    return <span className="text-xs text-muted-foreground">Can&apos;t buy one board lot</span>;
  }
  return (
    <span className="tabular-nums">
      {formatPhp(netIncomePhp)}
      <span className="block text-xs text-muted-foreground">
        {shares.toLocaleString()} shares
      </span>
    </span>
  );
}

function UpcomingCard({ upcoming }: { upcoming: UpcomingDividend[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Coming up</CardTitle>
        <CardDescription className="mt-1">
          Declared dividends with ex-dates in the next 60 days. You need to own the shares
          before the ex-date to receive one; buying just for it rarely pays, since the price
          usually drops by about the dividend on that day.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">No declared ex-dates in the next 60 days.</p>
        ) : (
          <ul className="divide-y">
            {upcoming.map((u) => (
              <li
                key={`${u.symbol}-${u.exDate}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm"
              >
                <span className="min-w-0">
                  <Link href={`/stock/${u.path}`} className="font-medium hover:underline">
                    {u.symbol}
                  </Link>{" "}
                  <span className="text-muted-foreground">{u.name}</span>
                </span>
                <span className="tabular-nums">
                  {perShare(u.netPerShare)} after tax
                  {u.netYieldPct != null ? (
                    <span className="text-muted-foreground"> ({u.netYieldPct.toFixed(2)}%)</span>
                  ) : null}
                  <span className="text-muted-foreground">
                    {" "}
                    · ex {shortDate(u.exDate)}
                    {u.paymentDate ? ` · paid ${shortDate(u.paymentDate)}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function DividendsContent({
  rows,
  upcoming,
  minLiquidValuePhp,
}: {
  rows: IncomeRow[];
  upcoming: UpcomingDividend[];
  minLiquidValuePhp: number;
}) {
  const [amountInput, setAmountInput] = useState(String(DEFAULT_AMOUNT_PHP));
  const [liquidOnly, setLiquidOnly] = useState(true);
  const [sort, setSort] = useState<SortKey>("yield");

  const parsed = Number(amountInput);
  const amountValid = Number.isInteger(parsed) && parsed > 0 && parsed <= MAX_AMOUNT_PHP;
  const amount = amountValid ? parsed : DEFAULT_AMOUNT_PHP;

  const isLiquid = (r: IncomeRow) => (r.medianValuePhp ?? 0) >= minLiquidValuePhp;
  const liquidCount = rows.filter(isLiquid).length;
  const shown = useMemo(() => {
    const list = liquidOnly ? rows.filter((r) => (r.medianValuePhp ?? 0) >= minLiquidValuePhp) : rows;
    if (sort === "yield") return list;
    return [...list].sort(
      (a, b) => (b.totalReturn1yPct ?? -Infinity) - (a.totalReturn1yPct ?? -Infinity),
    );
  }, [rows, liquidOnly, sort, minLiquidValuePhp]);

  return (
    <div className="space-y-6">
      <UpcomingCard upcoming={upcoming} />

      <Card>
        <CardHeader>
          <CardTitle>Who paid in the past 12 months</CardTitle>
          <CardDescription className="mt-1">
            Yield is what each stock paid per share over the past year, after withholding
            tax (10%; Canada takes 25% from Sun Life and Manulife), divided by today&apos;s
            price. It assumes the next year pays the
            same, which isn&apos;t guaranteed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
            <div className="space-y-2">
              <Label htmlFor="dividends-amount">If I invested (₱)</Label>
              <Input
                id="dividends-amount"
                inputMode="numeric"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value.replace(/[^\d]/g, ""))}
                aria-invalid={!amountValid}
                className="h-10 w-40"
              />
            </div>
            <div className="flex items-center gap-3 pb-2">
              <Switch
                id="dividends-liquid"
                checked={liquidOnly}
                onCheckedChange={(checked) => setLiquidOnly(checked)}
              />
              <Label htmlFor="dividends-liquid">
                Only stocks trading {compactPhp(minLiquidValuePhp)}+ a day ({liquidCount})
              </Label>
            </div>
            <div className="space-y-2">
              <span id="dividends-sort-label" className="text-sm font-medium">
                Sort by
              </span>
              <div role="group" aria-labelledby="dividends-sort-label" className="flex gap-2">
                {(
                  [
                    ["yield", "Yield"],
                    ["total", "1-year total return"],
                  ] as const
                ).map(([key, label]) => (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant={sort === key ? "default" : "outline"}
                    aria-pressed={sort === key}
                    onClick={() => setSort(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">No dividend payers to show.</p>
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableCaption className="sr-only">
                    Stocks that paid cash dividends in the past 12 months
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Stock</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-right">Paid, 12 months</TableHead>
                      <TableHead className="text-right">Yield after tax</TableHead>
                      <TableHead className="text-right">Price, 1 year</TableHead>
                      <TableHead className="text-right">Total, 1 year</TableHead>
                      <TableHead className="text-right">
                        Income a year on {formatPhp(amount)}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.map((r) => (
                      <TableRow key={r.symbol}>
                        <TableCell className="max-w-[220px] whitespace-normal">
                          <Link href={`/stock/${r.path}`} className="font-medium hover:underline">
                            {r.symbol}
                          </Link>
                          <Link
                            href={`/planner?ticker=${r.symbol}`}
                            className="ml-2 text-xs text-primary hover:underline"
                            aria-label={`Plan monthly investing in ${r.symbol}`}
                          >
                            Plan
                          </Link>
                          <span className="block truncate text-xs text-muted-foreground">
                            {r.name}
                          </span>
                          <TrapFlag row={r} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{perShare(r.price)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {perShare(r.ttmPerShare)}
                          <span className="block text-xs text-muted-foreground">
                            {r.payments} {r.payments === 1 ? "payment" : "payments"}
                            {r.nextExDate ? ` · next ex ${shortDate(r.nextExDate)}` : ""}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <span className="font-semibold">{r.netYieldPct.toFixed(2)}%</span>
                          <span className="block text-xs text-muted-foreground">
                            {r.grossYieldPct.toFixed(2)}% before tax
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <Signed value={r.priceChange1yPct} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Signed value={r.totalReturn1yPct} />
                        </TableCell>
                        <TableCell className="text-right">
                          <IncomeCell row={r} amount={amount} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <ul className="space-y-3 md:hidden">
                {shown.map((r) => (
                  <li key={r.symbol} className="rounded-lg border p-3 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link href={`/stock/${r.path}`} className="font-medium hover:underline">
                        {r.symbol}
                      </Link>
                      <span className="font-semibold tabular-nums">
                        {r.netYieldPct.toFixed(2)}% after tax
                      </span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{r.name}</div>
                    <TrapFlag row={r} />
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                      <dt className="text-muted-foreground">Paid, 12 months</dt>
                      <dd className="text-right tabular-nums">
                        {perShare(r.ttmPerShare)} ({r.payments}×)
                      </dd>
                      <dt className="text-muted-foreground">Price</dt>
                      <dd className="text-right tabular-nums">{perShare(r.price)}</dd>
                      <dt className="text-muted-foreground">Price, 1 year</dt>
                      <dd className="text-right">
                        <Signed value={r.priceChange1yPct} />
                      </dd>
                      <dt className="text-muted-foreground">Total, 1 year</dt>
                      <dd className="text-right">
                        <Signed value={r.totalReturn1yPct} />
                      </dd>
                      <dt className="text-muted-foreground">Income on {formatPhp(amount)}</dt>
                      <dd className="text-right">
                        <IncomeCell row={r} amount={amount} />
                      </dd>
                    </dl>
                    <Link
                      href={`/planner?ticker=${r.symbol}`}
                      className="mt-2 inline-block text-primary hover:underline"
                    >
                      Plan monthly investing in {r.symbol}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
