import { describe, expect, it } from "vitest";

import type { Transaction } from "@/lib/portfolio/compute";
import {
  findHeaderRow,
  guessColumns,
  guessDateOrder,
  hasAmbiguousDates,
  missingFields,
  parseAmount,
  parseCsv,
  parseSide,
  parseTicker,
  parseTradeDate,
  planImport,
} from "@/lib/portfolio/csv-import";

const TODAY = "2026-12-09";

function plan(text: string, existing: Transaction[] = []) {
  const rows = parseCsv(text);
  const header = findHeaderRow(rows);
  const map = guessColumns(rows[header]!);
  const dates = rows.slice(header + 1).map((r) => (map.date == null ? "" : (r[map.date] ?? "")));
  return { header, map, ...planImport(rows, header, map, guessDateOrder(dates), TODAY, existing) };
}

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, CRLF and a BOM", () => {
    expect(parseCsv('﻿a,b\r\n"1,000","say ""hi"""\r\n\r\nx,y')).toEqual([
      ["a", "b"],
      ["1,000", 'say "hi"'],
      ["x", "y"],
    ]);
  });

  it("detects tab and semicolon files", () => {
    expect(parseCsv("Date\tStock\n2026-01-02\tBDO")).toEqual([
      ["Date", "Stock"],
      ["2026-01-02", "BDO"],
    ]);
    expect(parseCsv("Date;Stock;Price\n2026-01-02;BDO;1,5")[1]).toEqual(["2026-01-02", "BDO", "1,5"]);
  });
});

describe("guessColumns", () => {
  it("maps common header names", () => {
    expect(
      guessColumns(["Trade Date", "Settlement Date", "Action", "Stock Code", "Quantity", "Price", "Gross Amount", "Net Amount"]),
    ).toEqual({ date: 0, side: 2, ticker: 3, shares: 4, price: 5, amount: 6 });
  });

  it("doesn't read a transaction date as the side", () => {
    expect(guessColumns(["Transaction Date", "Transaction Type", "Symbol", "Shares", "Avg Price"])).toMatchObject({
      date: 0,
      side: 1,
      ticker: 2,
      shares: 3,
      price: 4,
    });
  });

  it("leaves unknown columns unmapped", () => {
    expect(guessColumns(["foo", "bar"])).toEqual({
      date: null,
      side: null,
      ticker: null,
      shares: null,
      price: null,
      amount: null,
    });
    expect(missingFields(guessColumns(["foo"]))).toEqual(["date", "stock", "shares", "price or total amount"]);
  });

  it("finds the header below title lines", () => {
    const rows = parseCsv("Trade History\nAccount: 1234\nDate,Side,Symbol,Qty,Price\n2026-01-02,B,BDO,10,150");
    expect(findHeaderRow(rows)).toBe(2);
  });
});

describe("value parsing", () => {
  it.each([
    ["2026-12-09", "mdy", "2026-12-09"],
    ["2026/1/5 10:31:00", "mdy", "2026-01-05"],
    ["12/09/2026", "mdy", "2026-12-09"],
    ["12/09/2026", "dmy", "2026-09-12"],
    ["1/5/26", "mdy", "2026-01-05"],
    ["Dec 9, 2026", "mdy", "2026-12-09"],
    ["December 09 2026", "dmy", "2026-12-09"],
    ["09-Dec-2026", "mdy", "2026-12-09"],
    ["9 Dec 26", "mdy", "2026-12-09"],
    ["02/30/2026", "mdy", null],
    ["yesterday", "mdy", null],
  ] as const)("date %s (%s) → %s", (raw, order, expected) => {
    expect(parseTradeDate(raw, order)).toBe(expected);
  });

  it("guesses day-first only when a date demands it", () => {
    expect(guessDateOrder(["01/05/2026", "03/04/2026"])).toBe("mdy");
    expect(guessDateOrder(["01/05/2026", "13/04/2026"])).toBe("dmy");
    expect(hasAmbiguousDates(["01/05/2026"])).toBe(true);
    expect(hasAmbiguousDates(["13/05/2026", "2026-01-05", "05/05/2026"])).toBe(false);
  });

  it.each([
    ["B", "buy"],
    ["Buy", "buy"],
    ["BOUGHT", "buy"],
    ["Buy Order", "buy"],
    ["s", "sell"],
    ["SOLD", "sell"],
    ["Sale", "sell"],
    ["Cash Dividend", null],
    ["Deposit", null],
    ["", null],
  ] as const)("side %s → %s", (raw, expected) => {
    expect(parseSide(raw)).toBe(expected);
  });

  it.each([
    ["1,234.50", 1234.5],
    ["₱1,234.50", 1234.5],
    ["PHP 12", 12],
    ["(1,000)", -1000],
    ["-100", -100],
    [".5", 0.5],
    ["abc", null],
    ["", null],
  ] as const)("amount %s → %s", (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });

  it("matches listed tickers in several spellings", () => {
    expect(parseTicker("bdo")).toBe("BDO.PS");
    expect(parseTicker("BDO.PS")).toBe("BDO.PS");
    expect(parseTicker("BDO - BDO Unibank")).toBe("BDO.PS");
    expect(parseTicker("NOTREAL")).toBeNull();
    expect(parseTicker("")).toBeNull();
  });
});

describe("planImport", () => {
  it("reads a typical export, skipping non-trades", () => {
    const result = plan(
      [
        "Trade Date,Action,Stock,Quantity,Price,Gross Amount,Net Amount",
        '01/05/2026,BUY,BDO,"1,000",150.00,"150,000.00","150,421.20"',
        "02/10/2026,Cash Dividend,BDO,,,1000.00,900.00",
        "03/02/2026,SELL,BDO,400,160,64000,63700",
        "03/02/2026,BUY,NOTREAL,10,1,10,10",
      ].join("\n"),
    );
    expect(result.trades).toEqual([
      { side: "buy", ticker: "BDO.PS", date: "2026-01-05", shares: 1000, price: 150 },
      { side: "sell", ticker: "BDO.PS", date: "2026-03-02", shares: 400, price: 160 },
    ]);
    expect(result.rows.map((r) => [r.line, r.status])).toEqual([
      [2, "ok"],
      [3, "skipped"],
      [4, "ok"],
      [5, "error"],
    ]);
    expect(result.problem).toBeNull();
  });

  it("uses the sign of shares when there's no side column, and amount when there's no price", () => {
    const result = plan("Date,Symbol,Qty,Amount\n2026-01-05,ALI,100,2500\n2026-02-05,ALI,-100,2600");
    expect(result.trades).toEqual([
      { side: "buy", ticker: "ALI.PS", date: "2026-01-05", shares: 100, price: 25 },
      { side: "sell", ticker: "ALI.PS", date: "2026-02-05", shares: 100, price: 26 },
    ]);
  });

  it("skips trades already in the portfolio, once each", () => {
    const existing: Transaction[] = [
      { id: "x", side: "buy", ticker: "BDO.PS", date: "2026-01-05", shares: 10, price: 150 },
    ];
    const result = plan(
      "Date,Side,Symbol,Qty,Price\n2026-01-05,B,BDO,10,150\n2026-01-05,B,BDO,10,150",
      existing,
    );
    expect(result.rows.map((r) => r.status)).toEqual(["duplicate", "ok"]);
    expect(result.trades).toHaveLength(1);
  });

  it("flags a sell the buys don't cover", () => {
    const result = plan("Date,Side,Symbol,Qty,Price\n2026-01-05,S,BDO,10,150");
    expect(result.trades).toHaveLength(1);
    expect(result.problem).toMatch(/only hold 0/);
  });

  it("rejects future dates and fractional shares row by row", () => {
    const result = plan("Date,Side,Symbol,Qty,Price\n2027-01-05,B,BDO,10,150\n2026-01-05,B,BDO,1.5,150");
    expect(result.rows).toEqual([
      { line: 2, status: "error", reason: "The date can't be in the future." },
      { line: 3, status: "error", reason: "Shares must be a whole number above zero." },
    ]);
  });
});
