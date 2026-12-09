import { TICKER_BY_SYMBOL } from "@/lib/constants/tickers";
import { checkTransactions, type Side, type Transaction } from "@/lib/portfolio/compute";
import {
  PORTFOLIO_MAX_TRANSACTIONS,
  validateFields,
  type TransactionInput,
} from "@/lib/portfolio/validate";

/**
 * Trades from a broker's CSV export. Brokers each lay their files out
 * differently and don't document them, so nothing here is tied to one
 * broker: the columns are guessed from the header, the user can correct
 * the guess, and every row goes through the same checks as the form.
 */

export const IMPORT_FIELDS = ["date", "side", "ticker", "shares", "price", "amount"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** Column index per field; null when the file has no such column. */
export type ColumnMap = Record<ImportField, number | null>;

/** How to read numeric dates like 03/04/2026. ISO and month-name dates
 * are unambiguous and read the same either way. */
export type DateOrder = "mdy" | "dmy";

export const PORTFOLIO_IMPORT_MAX_BYTES = 2_000_000;

const DELIMITERS = [",", "\t", ";"] as const;

function countOutsideQuotes(line: string, ch: string): number {
  let n = 0;
  let quoted = false;
  for (const c of line) {
    if (c === '"') quoted = !quoted;
    else if (c === ch && !quoted) n++;
  }
  return n;
}

function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let best: string = ",";
  let bestCount = 0;
  for (const d of DELIMITERS) {
    const count = lines.reduce((s, l) => s + countOutsideQuotes(l, d), 0);
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

/** RFC 4180-style parsing (quoted fields, "" escapes, newlines inside
 * quotes) with the delimiter detected from the first lines. Blank lines
 * are dropped; cells are trimmed. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const delim = detectDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim() !== "")) rows.push(row.map((c) => c.trim()));
    row = [];
    cell = "";
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      endRow();
    } else {
      cell += c;
    }
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

/** Header names per field: an exact match beats a partial one. */
const HEADER_WORDS: Record<ImportField, { exact: string[]; partial: string[]; never?: string[] }> = {
  date: {
    exact: ["tradedate", "transactiondate", "date", "transdate", "orderdate", "executiondate", "matcheddate", "datetime"],
    partial: ["date"],
    never: ["settle", "due", "payment", "record", "exdate"],
  },
  side: {
    exact: ["side", "action", "buysell", "bs", "transactiontype", "transtype", "tradetype", "ordertype", "type", "transaction", "activity"],
    partial: ["buysell", "side", "action", "type"],
  },
  ticker: {
    exact: ["symbol", "stock", "stockcode", "ticker", "code", "security", "securitycode", "stocksymbol", "instrument"],
    partial: ["symbol", "stock", "ticker", "security"],
    never: ["name", "qty", "quantity", "price"],
  },
  shares: {
    exact: ["shares", "quantity", "qty", "volume", "units", "noofshares", "numberofshares", "matchedqty", "executedqty", "filledqty", "matchedquantity"],
    partial: ["qty", "quantity", "shares", "volume"],
  },
  price: {
    exact: ["price", "avgprice", "averageprice", "matchedprice", "executedprice", "tradeprice", "unitprice", "pricepershare", "priceshare"],
    partial: ["price"],
    never: ["net", "total", "amount"],
  },
  amount: {
    exact: ["grossamount", "amount", "gross", "grossvalue", "tradevalue", "value", "grosstradevalue"],
    partial: ["gross", "amount"],
    never: ["net", "fee", "commission", "tax", "vat"],
  },
};

function headerKey(cell: string): string {
  return cell.toLowerCase().replace(/[^a-z]/g, "");
}

function headerScore(field: ImportField, cell: string): number {
  const key = headerKey(cell);
  if (!key) return 0;
  const words = HEADER_WORDS[field];
  if (words.never?.some((w) => key.includes(w)) && !words.exact.includes(key)) return 0;
  if (words.exact.includes(key)) return 3;
  return words.partial.some((w) => key.includes(w)) ? 1 : 0;
}

/** Best-guess column per field from a header row; each column is used at
 * most once, strongest matches first. */
export function guessColumns(header: string[]): ColumnMap {
  const candidates: { field: ImportField; col: number; score: number }[] = [];
  for (const field of IMPORT_FIELDS) {
    header.forEach((cell, col) => {
      const score = headerScore(field, cell);
      if (score > 0) candidates.push({ field, col, score });
    });
  }
  // Higher score first; ties go to the earlier field (date before side,
  // so a "Transaction Date" column is never read as the side).
  candidates.sort(
    (a, b) => b.score - a.score || IMPORT_FIELDS.indexOf(a.field) - IMPORT_FIELDS.indexOf(b.field) || a.col - b.col,
  );
  const map: ColumnMap = { date: null, side: null, ticker: null, shares: null, price: null, amount: null };
  const used = new Set<number>();
  for (const c of candidates) {
    if (map[c.field] != null || used.has(c.col)) continue;
    map[c.field] = c.col;
    used.add(c.col);
  }
  return map;
}

function mappedCount(map: ColumnMap): number {
  return IMPORT_FIELDS.filter((f) => map[f] != null).length;
}

/** The header is the first of the opening rows whose cells look most like
 * column names; exports often start with a title or account line. */
export function findHeaderRow(rows: string[][]): number {
  let best = 0;
  let bestCount = -1;
  rows.slice(0, 15).forEach((row, i) => {
    const count = mappedCount(guessColumns(row));
    if (count > bestCount) {
      best = i;
      bestCount = count;
    }
  });
  return best;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null; // e.g. Feb 30
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function monthIndex(name: string): number | null {
  const i = MONTHS.indexOf(name.slice(0, 3).toLowerCase());
  return i >= 0 ? i + 1 : null;
}

/** A trade date as YYYY-MM-DD: 2026-12-09, 2026/12/09, 12/09/2026 or
 * 09/12/2026 (per `order`), Dec 9, 2026, 9 Dec 2026, 09-Dec-26. A trailing
 * time is ignored. */
export function parseTradeDate(raw: string, order: DateOrder): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
  if (m) {
    const [a, b, y] = [+m[1]!, +m[2]!, +m[3]!];
    return order === "mdy" ? iso(y, a, b) : iso(y, b, a);
  }
  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/);
  if (m) {
    const month = monthIndex(m[1]!);
    return month ? iso(+m[3]!, month, +m[2]!) : null;
  }
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})\.?[\s-],?\s*(\d{2}|\d{4})\b/);
  if (m) {
    const month = monthIndex(m[2]!);
    return month ? iso(+m[3]!, month, +m[1]!) : null;
  }
  return null;
}

/** dmy when some numeric date can only be day-first (13/01/2026),
 * otherwise mdy, the usual order in Philippine broker exports. */
export function guessDateOrder(values: string[]): DateOrder {
  let mdyPossible = true;
  let dmyPossible = true;
  for (const v of values) {
    const m = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/);
    if (!m) continue;
    if (+m[1]! > 12) mdyPossible = false;
    if (+m[2]! > 12) dmyPossible = false;
  }
  return !mdyPossible && dmyPossible ? "dmy" : "mdy";
}

/** True when numeric dates could be read either way (all parts ≤ 12). */
export function hasAmbiguousDates(values: string[]): boolean {
  return values.some((v) => {
    const m = v.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/);
    return m != null && +m[1]! <= 12 && +m[2]! <= 12 && m[1] !== m[2];
  });
}

/** "B", "Buy", "BOUGHT", "Buy Order" → buy; null for anything that isn't
 * a trade (dividends, deposits, fees). */
export function parseSide(raw: string): Side | null {
  const s = raw.trim().toLowerCase();
  if (s === "b" || /\b(buy|bought|purchase[ds]?)\b/.test(s)) return "buy";
  if (s === "s" || /\b(sell|sold|sale)\b/.test(s)) return "sell";
  return null;
}

/** "₱1,234.50", "PHP 1,234.50", "(1,234.50)", "-100" → signed number. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/₱|php|\s/gi, "").replace(/,/g, "");
  let sign = 1;
  const paren = s.match(/^\((.*)\)$/);
  if (paren) {
    s = paren[1]!;
    sign = -1;
  }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s) * sign;
  return Number.isFinite(n) ? n : null;
}

/** "BDO", "bdo", "BDO.PS", "BDO - BDO Unibank" → "BDO.PS" if listed. */
export function parseTicker(raw: string): string | null {
  const symbol = raw.trim().toUpperCase().match(/^[A-Z0-9]+/)?.[0];
  if (!symbol) return null;
  const ticker = `${symbol}.PS`;
  return TICKER_BY_SYMBOL[ticker] ? ticker : null;
}

export type ImportRow =
  | { line: number; status: "ok"; trade: TransactionInput }
  | { line: number; status: "duplicate"; trade: TransactionInput }
  | { line: number; status: "skipped" | "error"; reason: string };

export type ImportPlan = {
  rows: ImportRow[];
  /** New trades to add, in file order. */
  trades: TransactionInput[];
  /** Set when the trades can't be added as a whole: a sell not covered
   * by buys, or the portfolio size limit. */
  problem: string | null;
};

/** Fields the user must map before anything can be read. */
export function missingFields(map: ColumnMap): string[] {
  const missing: string[] = [];
  if (map.date == null) missing.push("date");
  if (map.ticker == null) missing.push("stock");
  if (map.shares == null) missing.push("shares");
  if (map.price == null && map.amount == null) missing.push("price or total amount");
  return missing;
}

function tradeKey(t: TransactionInput): string {
  return `${t.side}|${t.ticker}|${t.date}|${t.shares}|${t.price}`;
}

/** Reads every row below the header with the chosen columns. Without a
 * buy/sell column, negative shares (or amounts) mean a sell. Trades
 * already in the portfolio are marked duplicates, so re-importing the same
 * file adds nothing; repeated rows within the file are kept (two fills at
 * the same price are real). */
export function planImport(
  rows: string[][],
  headerIndex: number,
  map: ColumnMap,
  order: DateOrder,
  today: string,
  existing: Transaction[],
): ImportPlan {
  const existingKeys = new Map<string, number>();
  for (const t of existing) existingKeys.set(tradeKey(t), (existingKeys.get(tradeKey(t)) ?? 0) + 1);

  const out: ImportRow[] = [];
  const trades: TransactionInput[] = [];
  const cell = (row: string[], f: ImportField) => (map[f] == null ? "" : (row[map[f]!] ?? ""));

  rows.forEach((row, i) => {
    if (i <= headerIndex) return;
    const line = i + 1;

    let side: Side | null = null;
    if (map.side != null) {
      side = parseSide(cell(row, "side"));
      if (!side) {
        const label = cell(row, "side") || "blank";
        out.push({ line, status: "skipped", reason: `Not a buy or sell (${label}).` });
        return;
      }
    }

    const sharesRaw = parseAmount(cell(row, "shares"));
    const priceRaw = map.price != null ? parseAmount(cell(row, "price")) : null;
    const amountRaw = map.amount != null ? parseAmount(cell(row, "amount")) : null;
    if (sharesRaw == null || sharesRaw === 0) {
      out.push({ line, status: "error", reason: "No share count." });
      return;
    }
    if (!side) side = sharesRaw < 0 || (amountRaw != null && amountRaw < 0) ? "sell" : "buy";
    const shares = Math.abs(sharesRaw);

    let price = priceRaw != null ? Math.abs(priceRaw) : null;
    if ((price == null || price === 0) && amountRaw != null) {
      price = Math.round((Math.abs(amountRaw) / shares) * 10000) / 10000;
    }

    const rawTicker = cell(row, "ticker");
    const ticker = parseTicker(rawTicker);
    if (!ticker) {
      out.push({
        line,
        status: "error",
        reason: rawTicker ? `${rawTicker} isn't a PSE stock we know.` : "No stock.",
      });
      return;
    }
    const date = parseTradeDate(cell(row, "date"), order);
    if (!date) {
      out.push({ line, status: "error", reason: `Can't read the date "${cell(row, "date")}".` });
      return;
    }

    const checked = validateFields(
      { side, ticker, date, shares: String(shares), price: String(price ?? "") },
      today,
    );
    if (!checked.ok) {
      out.push({ line, status: "error", reason: checked.error });
      return;
    }

    const key = tradeKey(checked.value);
    const left = existingKeys.get(key) ?? 0;
    if (left > 0) {
      existingKeys.set(key, left - 1);
      out.push({ line, status: "duplicate", trade: checked.value });
      return;
    }
    out.push({ line, status: "ok", trade: checked.value });
    trades.push(checked.value);
  });

  let problem: string | null = null;
  if (existing.length + trades.length > PORTFOLIO_MAX_TRANSACTIONS) {
    problem = `A portfolio can hold up to ${PORTFOLIO_MAX_TRANSACTIONS} trades; this would make ${existing.length + trades.length}.`;
  } else if (trades.length > 0) {
    problem = checkTransactions([
      ...existing,
      ...trades.map((t, i) => ({ ...t, id: `import-${i}` })),
    ]);
  }
  return { rows: out, trades, problem };
}
