"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";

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
  type Holding,
  type PortfolioMarket,
  type PortfolioResult,
} from "@/lib/portfolio/compute";
import type { PortfolioMarketResponse } from "@/lib/portfolio/types";
import { usePortfolioStore, validateBuy } from "@/lib/stores/portfolio-store";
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

function AddBuyForm({ today }: { today: string }) {
  const addBuy = usePortfolioStore((s) => s.addBuy);
  const [ticker, setTicker] = useState("");
  const [date, setDate] = useState(today);
  const [shares, setShares] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const result = validateBuy({ ticker, date, shares, price }, today);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (!addBuy(result.buy)) {
      setError("That's the most buys this page can hold.");
      return;
    }
    setError(null);
    setShares("");
    setPrice("");
  }

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end">
      <div className="space-y-2">
        <Label htmlFor="portfolio-ticker">Stock or ETF</Label>
        <TickerCombobox value={ticker} onSelect={setTicker} triggerId="portfolio-ticker" className="h-10" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="portfolio-date">Bought on</Label>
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
        Add buy
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive sm:col-span-2 lg:col-span-5">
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
        <Stat label="Money put in" value={formatPhp(t.cost)} sub="estimated fees included" />
      </div>
    );
  }
  const vsBenchmark = result.benchmark ? t.totalReturnPct - result.benchmark.totalReturnPct : null;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="Money put in" value={formatPhp(t.cost)} sub="estimated fees included" />
      <Stat label="If sold today" value={formatPhp(t.valueAfterSale)} sub="after selling fees and tax" />
      <Stat
        label="Total return"
        value={signedPhp(t.totalReturnPhp)}
        sub={`${formatSignedPct(t.totalReturnPct)} · incl. ${formatPhp(t.dividendsEarned)} dividends`}
        tone={t.totalReturnPhp}
      />
      <Stat
        label={result.benchmark ? `Same pesos in ${result.benchmark.ticker}` : "vs the index fund"}
        value={result.benchmark ? formatSignedPct(result.benchmark.totalReturnPct) : "—"}
        sub={
          vsBenchmark != null
            ? `You're ${vsBenchmark >= 0 ? "ahead" : "behind"} by ${Math.abs(vsBenchmark).toFixed(1)} points`
            : "Needs fund prices back to your first buy"
        }
        tone={vsBenchmark ?? undefined}
      />
    </div>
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

function BuysList() {
  const buys = usePortfolioStore((s) => s.buys);
  const removeBuy = usePortfolioStore((s) => s.removeBuy);
  const sorted = [...buys].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <ul className="divide-y text-sm">
      {sorted.map((b) => (
        <li key={b.id} className="flex items-center justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="font-medium">{tickerToSymbol(b.ticker)}</span>{" "}
            <span className="text-muted-foreground">
              {shortDate(b.date)} · {b.shares.toLocaleString()} at {peso(b.price, b.price < 1 ? 4 : 2)} ·{" "}
              {formatPhp(buyCost(b))} with fees
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${tickerToSymbol(b.ticker)} buy on ${shortDate(b.date)}`}
            onClick={() => removeBuy(b.id)}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function PortfolioContent() {
  const isClient = useIsClient();
  const buys = usePortfolioStore((s) => s.buys);
  const today = manilaToday();
  const [response, setResponse] = useState<{ key: string; data?: PortfolioMarketResponse; error?: string } | null>(null);

  const tickersKey = [...new Set(buys.map((b) => b.ticker))].sort().join(",");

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
  const result = useMemo(() => computePortfolio(buys, market), [buys, market]);
  const loading = tickersKey !== "" && response?.key !== tickersKey;

  if (!isClient) {
    return <div className="h-64 animate-pulse rounded-lg border bg-muted/30" />;
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Add a buy</CardTitle>
          <CardDescription className="mt-1">
            Enter each purchase from your broker. Saved in this browser only — nothing about
            your holdings is sent anywhere, just the list of tickers to price them.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AddBuyForm today={today} />
        </CardContent>
      </Card>

      {buys.length === 0 ? (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No holdings yet. Add your first buy above to see its value after costs, the
          dividends it has earned, and how it compares with simply buying the index.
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

            <Card>
              <CardHeader>
                <CardTitle>Holdings</CardTitle>
              </CardHeader>
              <CardContent>
                <HoldingsTable holdings={result.holdings} />
              </CardContent>
            </Card>

            {result.upcoming.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>Dividends coming to you</CardTitle>
                  <CardDescription className="mt-1">
                    Declared, with ex-dates still ahead, for shares you held before them.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="divide-y text-sm">
                    {result.upcoming.map((u) => (
                      <li key={`${u.ticker}-${u.exDate}`} className="flex flex-wrap justify-between gap-2 py-2">
                        <span>
                          <span className="font-medium">{tickerToSymbol(u.ticker)}</span>{" "}
                          <span className="text-muted-foreground">
                            {u.shares.toLocaleString()} shares × {peso(u.amountPerShare, u.amountPerShare < 1 ? 4 : 2)}
                          </span>
                        </span>
                        <span className="tabular-nums">
                          {peso(u.expectedNet)} after tax
                          <span className="text-muted-foreground">
                            {" "}
                            · ex {shortDate(u.exDate)}
                            {u.paymentDate ? ` · paid ${shortDate(u.paymentDate)}` : ""}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle>Your buys</CardTitle>
              </CardHeader>
              <CardContent>
                <BuysList />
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
            {live?.dividendDataFrom && buys.some((b) => b.date < live.dividendDataFrom!) ? (
              <p className="font-medium text-foreground">
                Dividends before {live.dividendDataFrom}{" "}aren&apos;t in our data, so returns on older
                buys are understated.
              </p>
            ) : null}
            <p>
              Fees are estimated from PSE rates (0.25% commission, ₱20 minimum, + VAT, plus PSE
              and clearing fees; 0.1% tax when selling) — your broker&apos;s may differ. Dividends
              are cash dividends after 10% withholding tax, counted for shares bought before each
              ex-date. The comparison puts each buy&apos;s full cost into{" "}
              {result.benchmark?.ticker ?? "FMETF"}{" "}on the same day. Sales aren&apos;t tracked yet:
              remove a buy once you&apos;ve sold it. Educational only, not financial advice.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
