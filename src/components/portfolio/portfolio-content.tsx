"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Trash2, Upload } from "lucide-react";

import { CostsCard } from "@/components/portfolio/costs-card";
import { CsvImportCard } from "@/components/portfolio/csv-import-card";
import { PortfolioHistoryChart } from "@/components/portfolio/portfolio-history-chart-lazy";
import { DividendCalendarCard } from "@/components/portfolio/dividend-calendar-card";
import { TickerCombobox } from "@/components/shared/ticker-combobox";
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
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { manilaToday } from "@/lib/dates/manila";
import { useIsClient } from "@/lib/hooks/use-is-client";
import { tickerToSymbol } from "@/lib/market/symbol";
import { formatPhp, formatSignedPct } from "@/lib/planner/format";
import {
  buyCost,
  computePortfolio,
  sellProceeds,
  type Holding,
  type PortfolioMarket,
  type PortfolioResult,
  type RealizedSale,
  type Side,
} from "@/lib/portfolio/compute";
import { costBreakdown } from "@/lib/portfolio/costs";
import { dividendCalendar } from "@/lib/portfolio/dividend-calendar";
import { portfolioHistory } from "@/lib/portfolio/history";
import type { PortfolioMarketResponse } from "@/lib/portfolio/types";
import { parseBackup, toBackupJson, validateFields } from "@/lib/portfolio/validate";
import { usePortfolioStore } from "@/lib/stores/portfolio-store";
import { cn } from "@/lib/utils";

function peso(value: number, digits = 2): string {
  return `₱${value.toLocaleString("en-PH", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function signedPhp(value: number): string {
  return `${value >= 0 ? "+" : "−"}${formatPhp(Math.abs(value))}`;
}

function Tone({ value, children }: { value: number | null; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "tabular-nums",
        value != null && value > 0 && "text-trend-up",
        value != null && value < 0 && "text-trend-down",
      )}
    >
      {children}
    </span>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: React.ReactNode; tone?: number }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold">
        <Tone value={tone ?? null}>{value}</Tone>
      </div>
      {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function TradeForm({ today }: { today: string }) {
  const addTransaction = usePortfolioStore((s) => s.addTransaction);
  const [side, setSide] = useState<Side>("buy");
  const [ticker, setTicker] = useState("");
  const [date, setDate] = useState(today);
  const [shares, setShares] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const fields = validateFields({ side, ticker, date, shares, price }, today);
    if (!fields.ok) {
      setError(fields.error);
      return;
    }
    const added = addTransaction(fields.value);
    if (!added.ok) {
      setError(added.error);
      return;
    }
    setError(null);
    setShares("");
    setPrice("");
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div role="group" aria-label="Trade type" className="flex gap-2">
        {(["buy", "sell"] as const).map((s) => (
          <Button
            key={s}
            type="button"
            size="sm"
            variant={side === s ? "default" : "outline"}
            aria-pressed={side === s}
            onClick={() => {
              setSide(s);
              setError(null);
            }}
          >
            {s === "buy" ? "Buy" : "Sell"}
          </Button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end">
        <div className="space-y-2">
          <Label htmlFor="portfolio-ticker">Stock or ETF</Label>
          <TickerCombobox value={ticker} onSelect={setTicker} triggerId="portfolio-ticker" className="h-10" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="portfolio-date">{side === "buy" ? "Bought on" : "Sold on"}</Label>
          <Input
            id="portfolio-date"
            type="date"
            value={date}
            max={today}
            onChange={(e) => setDate(e.target.value)}
            className="h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="portfolio-shares">Shares</Label>
          <Input
            id="portfolio-shares"
            placeholder="e.g. 100"
            inputMode="numeric"
            value={shares}
            onChange={(e) => setShares(e.target.value.replace(/[^\d]/g, ""))}
            className="h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="portfolio-price">Price per share (₱)</Label>
          <Input
            id="portfolio-price"
            placeholder="e.g. 124.50"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))}
            className="h-10"
          />
        </div>
        <Button type="submit" className="h-10">
          {side === "buy" ? "Add buy" : "Add sell"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function Summary({ result, market }: { result: PortfolioResult; market: "live" | "none" }) {
  const t = result.totals;
  if (market === "none") {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Money put in" value={formatPhp(t.invested)} sub="estimated fees included" />
      </div>
    );
  }
  const vsBenchmark = result.benchmark ? t.totalReturnPct - result.benchmark.totalReturnPct : null;
  const parts = [
    t.realizedPhp !== 0 ? `${signedPhp(t.realizedPhp)} from sales` : null,
    `${formatPhp(t.dividendsEarned)} dividends`,
  ].filter(Boolean);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="Money put in" value={formatPhp(t.invested)} sub="all buys, estimated fees included" />
      <Stat
        label="Holdings if sold today"
        value={formatPhp(t.valueAfterSale)}
        sub="after selling fees and tax"
      />
      <Stat
        label="Total return"
        value={signedPhp(t.totalReturnPhp)}
        sub={`${formatSignedPct(t.totalReturnPct)} · incl. ${parts.join(" and ")}`}
        tone={t.totalReturnPhp}
      />
      <Stat
        label={result.benchmark ? `Same money in ${result.benchmark.ticker}` : "vs the index fund"}
        value={result.benchmark ? formatSignedPct(result.benchmark.totalReturnPct) : "—"}
        sub={
          vsBenchmark != null
            ? `You're ${vsBenchmark >= 0 ? "ahead" : "behind"} by ${Math.abs(vsBenchmark).toFixed(1)} points`
            : "Needs fund prices back to your first trade"
        }
        tone={vsBenchmark ?? undefined}
      />
    </div>
  );
}

function SalesList({ sales }: { sales: RealizedSale[] }) {
  return (
    <ul className="divide-y text-sm">
      {sales.map((s) => (
        <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
          <span>
            <span className="font-medium">{tickerToSymbol(s.ticker)}</span>{" "}
            <span className="text-muted-foreground">
              {shortDate(s.date)} · {s.shares.toLocaleString()} shares · got {formatPhp(s.proceeds)}, cost{" "}
              {formatPhp(s.costBasis)}
            </span>
          </span>
          <Tone value={s.gainPhp}>
            {signedPhp(s.gainPhp)} ({formatSignedPct(s.gainPct)})
          </Tone>
        </li>
      ))}
    </ul>
  );
}

function HoldingsTable({ holdings }: { holdings: Holding[] }) {
  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableCaption className="sr-only">Your holdings</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Stock</TableHead>
              <TableHead className="text-right">Shares</TableHead>
              <TableHead className="text-right">Avg cost</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">If sold</TableHead>
              <TableHead className="text-right">Gain</TableHead>
              <TableHead className="text-right">Dividends</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {holdings.map((h) => (
              <TableRow key={h.ticker}>
                <TableCell>
                  <Link href={`/stock/${tickerToSymbol(h.ticker).toLowerCase()}`} className="font-medium hover:underline">
                    {tickerToSymbol(h.ticker)}
                  </Link>
                  <span className="block text-xs text-muted-foreground">since {shortDate(h.firstBuyDate)}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{h.shares.toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{peso(h.avgCostPerShare)}</TableCell>
                <TableCell className="text-right tabular-nums">{h.price != null ? peso(h.price) : "—"}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {h.valueAfterSale != null ? formatPhp(h.valueAfterSale) : "—"}
                </TableCell>
                <TableCell className="text-right">
                  {h.gainPhp != null ? (
                    <Tone value={h.gainPhp}>
                      {signedPhp(h.gainPhp)}
                      <span className="block text-xs">{formatSignedPct(h.gainPct!)}</span>
                    </Tone>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatPhp(h.dividendsEarned)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="space-y-3 md:hidden">
        {holdings.map((h) => (
          <li key={h.ticker} className="rounded-lg border p-3 text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <Link href={`/stock/${tickerToSymbol(h.ticker).toLowerCase()}`} className="font-medium hover:underline">
                {tickerToSymbol(h.ticker)}
              </Link>
              {h.gainPhp != null ? (
                <Tone value={h.gainPhp}>
                  {signedPhp(h.gainPhp)} ({formatSignedPct(h.gainPct!)})
                </Tone>
              ) : null}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">Shares</dt>
              <dd className="text-right tabular-nums">{h.shares.toLocaleString()}</dd>
              <dt className="text-muted-foreground">Avg cost</dt>
              <dd className="text-right tabular-nums">{peso(h.avgCostPerShare)}</dd>
              <dt className="text-muted-foreground">Price</dt>
              <dd className="text-right tabular-nums">{h.price != null ? peso(h.price) : "—"}</dd>
              <dt className="text-muted-foreground">If sold</dt>
              <dd className="text-right tabular-nums">
                {h.valueAfterSale != null ? formatPhp(h.valueAfterSale) : "—"}
              </dd>
              <dt className="text-muted-foreground">Dividends</dt>
              <dd className="text-right tabular-nums">{formatPhp(h.dividendsEarned)}</dd>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

function TradesList() {
  const transactions = usePortfolioStore((s) => s.transactions);
  const removeTransaction = usePortfolioStore((s) => s.removeTransaction);
  const [error, setError] = useState<string | null>(null);
  const sorted = [...transactions].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      {error ? (
        <p role="alert" className="mb-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <ul className="divide-y text-sm">
        {sorted.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span
                className={cn(
                  "mr-2 inline-block w-9 text-xs font-medium uppercase",
                  t.side === "buy" ? "text-muted-foreground" : "text-primary",
                )}
              >
                {t.side}
              </span>
              <span className="font-medium">{tickerToSymbol(t.ticker)}</span>{" "}
              <span className="text-muted-foreground">
                {shortDate(t.date)} · {t.shares.toLocaleString()} at {peso(t.price, t.price < 1 ? 4 : 2)} ·{" "}
                {t.side === "buy"
                  ? `${formatPhp(buyCost(t))} with fees`
                  : `${formatPhp(sellProceeds(t))} after fees and tax`}
              </span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${tickerToSymbol(t.ticker)} ${t.side} on ${shortDate(t.date)}`}
              onClick={() => {
                const result = removeTransaction(t.id);
                setError(result.ok ? null : result.error);
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}

function BackupCard({ today }: { today: string }) {
  const transactions = usePortfolioStore((s) => s.transactions);
  const replaceAll = usePortfolioStore((s) => s.replaceAll);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  function exportFile() {
    const blob = new Blob([toBackupJson(transactions, new Date().toISOString())], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stocklens-portfolio-${today}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ ok: true, text: `Saved ${transactions.length} trades.` });
  }

  async function importFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const parsed = parseBackup(await file.text(), today);
    if (!parsed.ok) {
      setMessage({ ok: false, text: parsed.error });
      return;
    }
    if (
      transactions.length > 0 &&
      !window.confirm(
        `Replace your ${transactions.length} trades here with the ${parsed.value.length} in this backup?`,
      )
    ) {
      return;
    }
    replaceAll(parsed.value);
    setMessage({ ok: true, text: `Loaded ${parsed.value.length} trades.` });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Backup</CardTitle>
        <CardDescription className="mt-1">
          Your trades are only in this browser. Save a backup file to keep them safe, or to open
          them on another device.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={exportFile} disabled={transactions.length === 0}>
            <Download className="h-4 w-4" aria-hidden />
            Export backup
          </Button>
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
            <Upload className="h-4 w-4" aria-hidden />
            Import backup
          </Button>
          <input
            ref={fileInput}
            type="file"
            aria-label="Backup file to import"
            tabIndex={-1}
            accept="application/json,.json"
            className="sr-only"
            onChange={importFile}
          />
        </div>
        {message ? (
          <p
            role={message.ok ? "status" : "alert"}
            className={cn("text-sm", message.ok ? "text-muted-foreground" : "text-destructive")}
          >
            {message.text}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function PortfolioContent() {
  const isClient = useIsClient();
  const transactions = usePortfolioStore((s) => s.transactions);
  const today = manilaToday();
  const [response, setResponse] = useState<{ key: string; data?: PortfolioMarketResponse; error?: string } | null>(null);

  const tickersKey = [...new Set(transactions.map((t) => t.ticker))].sort().join(",");

  useEffect(() => {
    if (!tickersKey) return;
    const controller = new AbortController();
    fetch(`/api/portfolio?tickers=${encodeURIComponent(tickersKey)}`, { signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json()) as PortfolioMarketResponse | { error: string };
        if (!res.ok || "error" in body) {
          throw new Error("error" in body ? body.error : `Request failed (${res.status})`);
        }
        setResponse({ key: tickersKey, data: body });
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setResponse({ key: tickersKey, error: err.message });
      });
    return () => controller.abort();
  }, [tickersKey]);

  const live = response?.data?.available ? response.data : null;
  const market: PortfolioMarket = useMemo(
    () => live ?? { asOf: today, prices: {}, dividends: {}, benchmark: null },
    [live, today],
  );
  const result = useMemo(() => computePortfolio(transactions, market), [transactions, market]);
  const history = useMemo(
    () =>
      live
        ? portfolioHistory({
            txns: transactions,
            closes: live.history,
            dividends: live.dividends,
            benchmark: live.benchmark?.bars ?? null,
            asOf: live.asOf,
          })
        : [],
    [transactions, live],
  );
  const costs = useMemo(() => costBreakdown(transactions, result), [transactions, result]);
  // Only with live dividend data: without it an empty calendar would
  // wrongly say nothing is coming.
  const calendar = useMemo(
    () => (live ? dividendCalendar(transactions, live.dividends, live.asOf) : null),
    [transactions, live],
  );
  const loading = tickersKey !== "" && response?.key !== tickersKey;

  if (!isClient) {
    return <div className="h-64 animate-pulse rounded-lg border bg-muted/30" />;
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Add a trade</CardTitle>
          <CardDescription className="mt-1">
            Enter each buy and sell from your broker. Saved in this browser only — nothing about
            your holdings is sent anywhere, just the list of tickers to price them.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TradeForm today={today} />
        </CardContent>
      </Card>

      {transactions.length === 0 ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No holdings yet. Add your first buy above, or import your broker&apos;s CSV below, to
          see its value after costs, the dividends it has earned, and how it compares with simply
          buying the index.
        </div>
      ) : (
        <>
          {response?.error ? (
            <p className="text-sm text-destructive">Couldn&apos;t load prices: {response.error}</p>
          ) : null}
          {response?.data && !response.data.available ? (
            <p className="text-sm text-muted-foreground">
              Live prices and dividends aren&apos;t available in this deployment, so only what
              you put in is shown.
            </p>
          ) : null}

          <div className={cn("space-y-6", loading && "opacity-60 transition-opacity")} aria-busy={loading}>
            <Summary result={result} market={live ? "live" : "none"} />

            {history.length >= 3 ? (
              <Card>
                <CardHeader>
                  <CardTitle>Over time</CardTitle>
                  <CardDescription className="mt-1">
                    What your stocks were worth each week, plus the dividends they&apos;d paid,
                    against the money you had in. Before selling costs.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <PortfolioHistoryChart points={history} benchmarkLabel={live?.benchmark?.ticker ?? null} />
                </CardContent>
              </Card>
            ) : null}

            {result.holdings.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>Holdings</CardTitle>
                </CardHeader>
                <CardContent>
                  <HoldingsTable holdings={result.holdings} />
                </CardContent>
              </Card>
            ) : null}

            {result.sales.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>Sold</CardTitle>
                  <CardDescription className="mt-1">
                    Each sale against your average cost at the time, after fees and tax.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <SalesList sales={result.sales} />
                </CardContent>
              </Card>
            ) : null}

            {costs.trades > 0 ? <CostsCard costs={costs} priced={live != null} /> : null}

            {calendar && result.holdings.length > 0 ? (
              <DividendCalendarCard calendar={calendar} openCost={result.totals.openCost} />
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle>Your trades</CardTitle>
              </CardHeader>
              <CardContent>
                <TradesList />
              </CardContent>
            </Card>

          </div>

          <div className="space-y-1 text-xs text-muted-foreground">
            {result.totals.missingPrices.length > 0 ? (
              <p className="font-medium text-foreground">
                No current price for {result.totals.missingPrices.map(tickerToSymbol).join(", ")}, so
                {result.totals.missingPrices.length === 1 ? " it's" : " they're"} left out of the
                returns.
              </p>
            ) : null}
            {live?.dividendDataFrom && transactions.some((t) => t.date < live.dividendDataFrom!) ? (
              <p className="font-medium text-foreground">
                Dividends before {live.dividendDataFrom}{" "}aren&apos;t in our data, so returns on older
                holdings are understated.
              </p>
            ) : null}
            <p>
              Fees are estimated from PSE rates (0.25% commission, ₱20 minimum, + VAT, plus PSE
              and clearing fees; 0.1% tax when selling) — your broker&apos;s may differ. Gains use
              average cost, as PSE brokers do. Dividends are cash dividends after withholding
              tax, for shares held before each ex-date: 10%, or Canada&apos;s 25% for Sun Life and
              Manulife (15% if your broker has filed an NR301 treaty form for you). The comparison runs the same money in and
              out of {result.benchmark?.ticker ?? "FMETF"}
              {" "}on the same days. Educational only, not financial advice.
            </p>
          </div>
        </>
      )}

      {/* Outside the branches so importing into an empty portfolio keeps
          its "Loaded N trades" message. */}
      <CsvImportCard today={today} />
      <BackupCard today={today} />
    </div>
  );
}
