import { describe, expect, it } from "vitest";

import { computePortfolio, type Transaction } from "@/lib/portfolio/compute";
import { portfolioHistory, weeklyBars } from "@/lib/portfolio/history";

/** Weekday bars from `from` for `days` calendar days, price from `priceAt`. */
function bars(from: string, days: number, priceAt: (i: number) => number) {
  const t0 = Date.parse(`${from}T00:00:00Z`);
  const out: { tradeDate: string; close: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(t0 + i * 86_400_000);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    out.push({ tradeDate: d.toISOString().slice(0, 10), close: priceAt(i) });
  }
  return out;
}

const txns: Transaction[] = [
  { id: "1", side: "buy", ticker: "BDO.PS", date: "2026-01-05", shares: 100, price: 100 },
  { id: "2", side: "buy", ticker: "BDO.PS", date: "2026-02-02", shares: 100, price: 110 },
  { id: "3", side: "sell", ticker: "BDO.PS", date: "2026-03-02", shares: 50, price: 120 },
];

const bdo = bars("2026-01-01", 120, (i) => 100 + i / 2);
const fmetf = bars("2025-12-01", 150, () => 100);
const dividends = { "BDO.PS": [{ exDate: "2026-02-10", paymentDate: "2026-02-25", amountPerShare: 1 }] };

describe("weeklyBars", () => {
  it("keeps the last bar of each Monday–Sunday week", () => {
    const w = weeklyBars(bars("2026-01-05", 14, (i) => i)); // Mon Jan 5 → Sun Jan 18
    expect(w.map((b) => b.tradeDate)).toEqual(["2026-01-09", "2026-01-16"]);
  });
});

describe("portfolioHistory", () => {
  const history = portfolioHistory({
    txns,
    closes: { "BDO.PS": bdo },
    dividends,
    benchmark: fmetf,
    asOf: "2026-04-30",
  });

  it("runs weekly from the first trade to today", () => {
    expect(history[0]!.date).toBe("2026-01-05");
    expect(history.at(-1)!.date).toBe("2026-04-30");
    expect(history.length).toBeGreaterThan(15);
  });

  it("tracks money in net of sales, and dividends from the ex-date", () => {
    const beforeDiv = history.filter((p) => p.date < "2026-02-10").at(-1)!;
    const afterDiv = history.find((p) => p.date >= "2026-02-10")!;
    // 200 shares held into the ex-date: ₱200 gross, ₱180 after 10% tax.
    const priceOn = (d: string) => bdo.filter((b) => b.tradeDate <= d).at(-1)!.close;
    expect(afterDiv.value - 200 * priceOn(afterDiv.date)).toBeCloseTo(180, 6);
    expect(beforeDiv.value).toBeCloseTo(200 * priceOn(beforeDiv.date), 6);
    expect(history.at(-1)!.netInvested).toBeLessThan(afterDiv.netInvested); // the sale took money out
  });

  it("ends at the summary's total return plus the cost of selling now", () => {
    const last = history.at(-1)!;
    const lastPrice = bdo.filter((b) => b.tradeDate <= "2026-04-30").at(-1)!.close;
    const result = computePortfolio(txns, {
      asOf: "2026-04-30",
      prices: { "BDO.PS": lastPrice },
      dividends,
      benchmark: null,
    });
    const exitCost = result.totals.value - result.totals.valueAfterSale;
    expect(last.value - last.netInvested).toBeCloseTo(result.totals.totalReturnPhp + exitCost, 6);
  });

  it("mirrors the cash flows in a flat benchmark, which only loses fees", () => {
    const last = history.at(-1)!;
    expect(last.benchmark).not.toBeNull();
    expect(last.benchmark!).toBeLessThan(last.netInvested);
    expect(last.benchmark!).toBeGreaterThan(last.netInvested - 200);
  });

  it("values a stock with no price history at its last trade price", () => {
    const h = portfolioHistory({ txns, closes: {}, dividends: {}, benchmark: fmetf, asOf: "2026-04-30" });
    expect(h.at(-1)!.value).toBe(150 * 120);
  });

  it("is empty with no trades", () => {
    expect(portfolioHistory({ txns: [], closes: {}, dividends: {}, benchmark: null, asOf: "2026-04-30" })).toEqual([]);
  });
});
