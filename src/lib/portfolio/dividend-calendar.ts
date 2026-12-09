import { dividendWithholdingRate } from "@/lib/market/pse-fees";
import type { PortfolioDividend, Transaction } from "@/lib/portfolio/compute";

/**
 * The next 12 months of dividend cash for what you hold, by the month it
 * should land. Three kinds of entry:
 * - "paying": the ex-date has passed and you qualified; payment is still ahead.
 * - "declared": announced, ex-date still ahead.
 * - "estimate": not announced yet; last year's payment a year on, at
 *   today's share count. Special dividends repeat here too, so estimates
 *   are a guide, not a promise.
 */

export type CalendarStatus = "paying" | "declared" | "estimate";

export type CalendarItem = {
  ticker: string;
  status: CalendarStatus;
  exDate: string;
  paymentDate: string | null;
  /** The month it's counted in, YYYY-MM: payment month, else ex-date month. */
  month: string;
  shares: number;
  amountPerShare: number;
  /** After withholding tax (10%; 25% for Canadian issuers). */
  net: number;
};

export type CalendarMonth = {
  month: string;
  items: CalendarItem[];
  total: number;
  /** paying + declared: the part already announced. */
  confirmed: number;
};

export type DividendCalendar = {
  months: CalendarMonth[];
  total: number;
  confirmed: number;
  estimated: number;
};

/** A declared dividend this close to an estimate's date is taken to be
 * the same payment, so the estimate is dropped. */
const SAME_PAYMENT_DAYS = 45;

const DAY_MS = 86_400_000;

function addYears(iso: string, years: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS;
}

function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

function sharesBefore(txns: Transaction[], ticker: string, date: string): number {
  return txns.reduce(
    (s, t) =>
      t.ticker === ticker && t.date < date ? s + (t.side === "buy" ? t.shares : -t.shares) : s,
    0,
  );
}

const net = (gross: number, ticker: string) => gross * (1 - dividendWithholdingRate(ticker));

export function dividendCalendar(
  txns: Transaction[],
  dividends: Record<string, PortfolioDividend[]>,
  asOf: string,
): DividendCalendar {
  const firstMonth = asOf.slice(0, 7);
  const yearAgo = addYears(asOf, -1);
  const items: CalendarItem[] = [];

  const tickers = [...new Set(txns.map((t) => t.ticker))];
  for (const ticker of tickers) {
    const list = [...(dividends[ticker] ?? [])].sort((a, b) => a.exDate.localeCompare(b.exDate));
    const heldNow = sharesBefore(txns, ticker, "9999-12-31");
    const known: CalendarItem[] = [];

    for (const d of list) {
      const month = (d.paymentDate ?? d.exDate).slice(0, 7);
      if (d.exDate > asOf) {
        // Shares held going into the ex-date: every trade so far counts.
        const shares = sharesBefore(txns, ticker, d.exDate);
        if (shares > 0) {
          known.push({ ticker, status: "declared", exDate: d.exDate, paymentDate: d.paymentDate, month, shares, amountPerShare: d.amountPerShare, net: net(shares * d.amountPerShare, ticker) });
        }
      } else if (d.paymentDate && d.paymentDate > asOf) {
        const shares = sharesBefore(txns, ticker, d.exDate);
        if (shares > 0) {
          known.push({ ticker, status: "paying", exDate: d.exDate, paymentDate: d.paymentDate, month, shares, amountPerShare: d.amountPerShare, net: net(shares * d.amountPerShare, ticker) });
        }
      }
    }
    items.push(...known);

    if (heldNow <= 0) continue;
    for (const d of list) {
      if (d.exDate <= yearAgo || d.exDate > asOf) continue;
      const exDate = addYears(d.exDate, 1);
      const paymentDate = d.paymentDate ? addYears(d.paymentDate, 1) : null;
      if (exDate <= asOf) continue;
      if (known.some((k) => daysBetween(k.exDate, exDate) <= SAME_PAYMENT_DAYS)) continue;
      items.push({
        ticker,
        status: "estimate",
        exDate,
        paymentDate,
        month: (paymentDate ?? exDate).slice(0, 7),
        shares: heldNow,
        amountPerShare: d.amountPerShare,
        net: net(heldNow * d.amountPerShare, ticker),
      });
    }
  }

  const order: Record<CalendarStatus, number> = { paying: 0, declared: 1, estimate: 2 };
  const months: CalendarMonth[] = [];
  for (let i = 0; i < 12; i++) {
    const month = addMonths(firstMonth, i);
    const inMonth = items
      .filter((it) => it.month === month)
      .sort(
        (a, b) =>
          (a.paymentDate ?? a.exDate).localeCompare(b.paymentDate ?? b.exDate) ||
          order[a.status] - order[b.status] ||
          a.ticker.localeCompare(b.ticker),
      );
    months.push({
      month,
      items: inMonth,
      total: inMonth.reduce((s, it) => s + it.net, 0),
      confirmed: inMonth.filter((it) => it.status !== "estimate").reduce((s, it) => s + it.net, 0),
    });
  }
  // Items dated past the 12th month (a payment over a year out) fall
  // outside every bucket and are left off.

  const total = months.reduce((s, m) => s + m.total, 0);
  const confirmed = months.reduce((s, m) => s + m.confirmed, 0);
  return { months, total, confirmed, estimated: total - confirmed };
}
