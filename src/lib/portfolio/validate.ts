import { SUPPORTED_TICKERS } from "@/lib/constants/tickers";
import { checkTransactions, type Side, type Transaction } from "@/lib/portfolio/compute";

export type TransactionInput = Omit<Transaction, "id">;

export type FieldsInput = {
  side: Side;
  ticker: string;
  date: string;
  shares: string;
  price: string;
};

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

/** Checks one trade's fields: a listed ticker, a real date no later than
 * today, whole shares and a positive price. Whether a sell is covered by
 * earlier buys is checkTransactions' job. */
export function validateFields(input: FieldsInput, today: string): Validation<TransactionInput> {
  const ticker = input.ticker.trim().toUpperCase();
  if (!SUPPORTED_TICKERS.some((t) => t.ticker === ticker)) {
    return { ok: false, error: "Pick a stock from the list." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date))) {
    return { ok: false, error: `Enter the date you ${input.side === "buy" ? "bought" : "sold"}.` };
  }
  if (input.date > today) return { ok: false, error: "The date can't be in the future." };
  if (input.date < "2000-01-01") return { ok: false, error: "That date is too far back." };
  const shares = Number(input.shares);
  if (!Number.isInteger(shares) || shares <= 0) {
    return { ok: false, error: "Shares must be a whole number above zero." };
  }
  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, error: "Enter the price per share." };
  }
  return { ok: true, value: { side: input.side, ticker, date: input.date, shares, price } };
}

export const BACKUP_FORMAT = "stocklens-portfolio";
export const BACKUP_VERSION = 1;
export const PORTFOLIO_MAX_TRANSACTIONS = 1000;

/** The file the Export button saves. */
export function toBackupJson(transactions: Transaction[], exportedAt: string): string {
  return `${JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt,
      transactions: transactions.map(({ side, ticker, date, shares, price }) => ({
        side,
        ticker,
        date,
        shares,
        price,
      })),
    },
    null,
    2,
  )}\n`;
}

/** Reads a backup file back, checking every trade the same way as the
 * form does. Ids are re-issued by the caller. */
export function parseBackup(text: string, today: string): Validation<TransactionInput[]> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't a StockLens portfolio backup." };
  }
  const d = data as { format?: unknown; version?: unknown; transactions?: unknown };
  if (d?.format !== BACKUP_FORMAT || !Array.isArray(d.transactions)) {
    return { ok: false, error: "That file isn't a StockLens portfolio backup." };
  }
  if (typeof d.version !== "number" || d.version > BACKUP_VERSION) {
    return { ok: false, error: "This backup is from a newer version of StockLens." };
  }
  if (d.transactions.length > PORTFOLIO_MAX_TRANSACTIONS) {
    return { ok: false, error: `A portfolio can hold up to ${PORTFOLIO_MAX_TRANSACTIONS} trades.` };
  }

  const out: TransactionInput[] = [];
  for (const [i, raw] of d.transactions.entries()) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const side = r.side === "buy" || r.side === "sell" ? r.side : null;
    if (!side) return { ok: false, error: `Trade ${i + 1}: side must be "buy" or "sell".` };
    const result = validateFields(
      {
        side,
        ticker: String(r.ticker ?? ""),
        date: String(r.date ?? ""),
        shares: String(r.shares ?? ""),
        price: String(r.price ?? ""),
      },
      today,
    );
    if (!result.ok) return { ok: false, error: `Trade ${i + 1}: ${result.error}` };
    out.push(result.value);
  }

  const coverage = checkTransactions(out.map((t, i) => ({ ...t, id: String(i) })));
  if (coverage) return { ok: false, error: coverage };
  return { ok: true, value: out };
}
