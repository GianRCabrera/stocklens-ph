"use client";

import { useMemo, useRef, useState } from "react";
import { FileSpreadsheet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { tickerToSymbol } from "@/lib/market/symbol";
import {
  PORTFOLIO_IMPORT_MAX_BYTES,
  findHeaderRow,
  guessColumns,
  guessDateOrder,
  hasAmbiguousDates,
  missingFields,
  parseCsv,
  planImport,
  type ColumnMap,
  type DateOrder,
  type ImportField,
  type ImportRow,
} from "@/lib/portfolio/csv-import";
import { usePortfolioStore } from "@/lib/stores/portfolio-store";
import { cn } from "@/lib/utils";

const FIELD_LABELS: Record<ImportField, string> = {
  date: "Trade date",
  side: "Buy or sell",
  ticker: "Stock",
  shares: "Shares",
  price: "Price per share",
  amount: "Total amount",
};

const FIELD_HINTS: Partial<Record<ImportField, string>> = {
  side: "Without one, negative shares count as sells.",
  amount: "Used only when there's no price column.",
};

const PREVIEW_ROWS = 50;

const SELECT_CLASS =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

type Loaded = {
  fileName: string;
  rows: string[][];
  headerIndex: number;
  map: ColumnMap;
  order: DateOrder;
};

function peso(n: number): string {
  return `₱${n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

function StatusCell({ row }: { row: ImportRow }) {
  if (row.status === "ok") return <span className="text-emerald-700 dark:text-emerald-400">New</span>;
  if (row.status === "duplicate") return <span className="text-muted-foreground">Already added</span>;
  return (
    <span className={row.status === "error" ? "text-destructive" : "text-muted-foreground"}>
      {row.status === "error" ? "Problem: " : "Skipped: "}
      {row.reason}
    </span>
  );
}

/** Trades from a broker's CSV export, added alongside what's already
 * here. The column guess is shown and editable before anything is added. */
export function CsvImportCard({ today }: { today: string }) {
  const transactions = usePortfolioStore((s) => s.transactions);
  const addTransactions = usePortfolioStore((s) => s.addTransactions);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function chooseFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > PORTFOLIO_IMPORT_MAX_BYTES) {
      setLoaded(null);
      setMessage({ ok: false, text: "That file is too big for a trade history (over 2 MB)." });
      return;
    }
    const rows = parseCsv(await file.text());
    if (rows.length < 2) {
      setLoaded(null);
      setMessage({ ok: false, text: "That file has no rows to read. Is it a CSV export?" });
      return;
    }
    const headerIndex = findHeaderRow(rows);
    const map = guessColumns(rows[headerIndex]!);
    const dates = map.date == null ? [] : rows.slice(headerIndex + 1).map((r) => r[map.date!] ?? "");
    setLoaded({ fileName: file.name, rows, headerIndex, map, order: guessDateOrder(dates) });
    setMessage(null);
  }

  const header = loaded ? loaded.rows[loaded.headerIndex]! : [];
  const missing = loaded ? missingFields(loaded.map) : [];
  const plan = useMemo(
    () =>
      loaded && missingFields(loaded.map).length === 0
        ? planImport(loaded.rows, loaded.headerIndex, loaded.map, loaded.order, today, transactions)
        : null,
    [loaded, today, transactions],
  );
  const dateValues =
    loaded && loaded.map.date != null
      ? loaded.rows.slice(loaded.headerIndex + 1).map((r) => r[loaded.map.date!] ?? "")
      : [];
  const counts = plan
    ? {
        ok: plan.trades.length,
        duplicate: plan.rows.filter((r) => r.status === "duplicate").length,
        skipped: plan.rows.filter((r) => r.status === "skipped").length,
        error: plan.rows.filter((r) => r.status === "error").length,
      }
    : null;

  function setColumn(field: ImportField, value: string) {
    if (!loaded) return;
    setLoaded({ ...loaded, map: { ...loaded.map, [field]: value === "" ? null : Number(value) } });
  }

  function addAll() {
    if (!plan || plan.problem || plan.trades.length === 0) return;
    const result = addTransactions(plan.trades);
    if (!result.ok) {
      setMessage({ ok: false, text: result.error });
      return;
    }
    setMessage({
      ok: true,
      text: `Added ${plan.trades.length} trade${plan.trades.length === 1 ? "" : "s"} from ${loaded!.fileName}.`,
    });
    setLoaded(null);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import from your broker</CardTitle>
        <CardDescription className="mt-1">
          Add trades from a CSV export (COL, BPI Trade, First Metrosec or any other). We guess
          which column is which — check the preview before adding. The file is read in this
          browser only.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
            <FileSpreadsheet className="h-4 w-4" aria-hidden />
            Choose CSV file
          </Button>
          <input
            ref={fileInput}
            type="file"
            aria-label="Broker CSV file to import"
            tabIndex={-1}
            accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
            className="sr-only"
            onChange={chooseFile}
          />
          {loaded ? (
            <span className="min-w-0 truncate text-sm text-muted-foreground">
              {loaded.fileName} · {loaded.rows.length - loaded.headerIndex - 1} rows
            </span>
          ) : null}
        </div>

        {loaded ? (
          <>
            <fieldset className="min-w-0 space-y-3">
              <legend className="text-sm font-medium">Which column is which</legend>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(Object.keys(FIELD_LABELS) as ImportField[]).map((field) => (
                  <div key={field} className="min-w-0 space-y-1">
                    <Label htmlFor={`csv-col-${field}`}>{FIELD_LABELS[field]}</Label>
                    <select
                      id={`csv-col-${field}`}
                      className={SELECT_CLASS}
                      value={loaded.map[field] ?? ""}
                      onChange={(e) => setColumn(field, e.target.value)}
                    >
                      <option value="">— none —</option>
                      {header.map((name, i) => (
                        <option key={i} value={i}>
                          {name || `Column ${i + 1}`}
                        </option>
                      ))}
                    </select>
                    {FIELD_HINTS[field] ? (
                      <p className="text-xs text-muted-foreground">{FIELD_HINTS[field]}</p>
                    ) : null}
                  </div>
                ))}
                {hasAmbiguousDates(dateValues) ? (
                  <div className="min-w-0 space-y-1">
                    <Label htmlFor="csv-date-order">Dates like 03/04/2026 mean</Label>
                    <select
                      id="csv-date-order"
                      className={SELECT_CLASS}
                      value={loaded.order}
                      onChange={(e) => setLoaded({ ...loaded, order: e.target.value as DateOrder })}
                    >
                      <option value="mdy">March 4 (month first)</option>
                      <option value="dmy">3 April (day first)</option>
                    </select>
                  </div>
                ) : null}
              </div>
            </fieldset>

            {missing.length > 0 ? (
              <p role="alert" className="text-sm text-destructive">
                Pick the column for: {missing.join(", ")}.
              </p>
            ) : null}

            {plan && counts ? (
              <div className="space-y-3">
                <p role="status" className="text-sm">
                  <span className="font-medium">
                    {counts.ok} new trade{counts.ok === 1 ? "" : "s"}
                  </span>
                  {counts.duplicate > 0 ? ` · ${counts.duplicate} already in your portfolio` : ""}
                  {counts.skipped > 0 ? ` · ${counts.skipped} not trades (skipped)` : ""}
                  {counts.error > 0 ? ` · ${counts.error} with problems (left out)` : ""}
                </p>
                {plan.problem ? (
                  <p role="alert" className="text-sm text-destructive">
                    Can&apos;t add these: {plan.problem} Is a buy missing from the file or from your
                    trades here?
                  </p>
                ) : null}

                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Line</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Trade</TableHead>
                        <TableHead className="text-right">Shares</TableHead>
                        <TableHead className="text-right">Price</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {plan.rows.slice(0, PREVIEW_ROWS).map((row) => {
                        const trade = "trade" in row ? row.trade : null;
                        return (
                          <TableRow key={row.line} className={cn(row.status !== "ok" && "text-muted-foreground")}>
                            <TableCell className="tabular-nums">{row.line}</TableCell>
                            <TableCell className="min-w-40 whitespace-normal">
                              <StatusCell row={row} />
                            </TableCell>
                            <TableCell className="whitespace-nowrap">{trade?.date ?? ""}</TableCell>
                            <TableCell className="whitespace-nowrap">
                              {trade ? `${trade.side === "buy" ? "Buy" : "Sell"} ${tickerToSymbol(trade.ticker)}` : ""}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {trade ? trade.shares.toLocaleString() : ""}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{trade ? peso(trade.price) : ""}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                {plan.rows.length > PREVIEW_ROWS ? (
                  <p className="text-xs text-muted-foreground">
                    Showing the first {PREVIEW_ROWS} of {plan.rows.length} rows.
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={addAll} disabled={counts.ok === 0 || plan.problem != null}>
                    Add {counts.ok} trade{counts.ok === 1 ? "" : "s"}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setLoaded(null)}>
                    Cancel
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Prices should be per share before fees; StockLens estimates the fees itself.
                </p>
              </div>
            ) : null}
          </>
        ) : null}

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
