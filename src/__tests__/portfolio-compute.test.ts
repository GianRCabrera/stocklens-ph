import { describe, expect, it } from "vitest";

import { buyFeePhp, sellFeePhp } from "@/lib/market/pse-fees";
import {
  buyCost,
  checkTransactions,
  computePortfolio,
  sellProceeds,
  type PortfolioMarket,
  type Transaction,
} from "@/lib/portfolio/compute";
import { parseBackup, toBackupJson, validateFields } from "@/lib/portfolio/validate";
import { migratePortfolioState } from "@/lib/stores/portfolio-store";

let seq = 0;
const tx = (
  side: Transaction["side"],
  ticker: string,
  date: string,
  shares: number,
  price: number,
): Transaction => ({ id: String(++seq), side, ticker, date, shares, price });

const market: PortfolioMarket = {
  asOf: "2026-12-06",
  prices: { "BDO.PS": 120, "TEL.PS": 900 },
  dividends: {
    "BDO.PS": [
      { exDate: "2026-03-12", paymentDate: "2026-03-26", amountPerShare: 1.1 },
      { exDate: "2026-09-11", paymentDate: "2026-09-25", amountPerShare: 1.1 },
      { exDate: "2026-12-20", paymentDate: "2027-01-05", amountPerShare: 1.1 },
    ],
  },
  benchmark: {
    ticker: "FMETF.PS",
    bars: [
      { tradeDate: "2026-01-05", close: 100 },
      { tradeDate: "2026-06-01", close: 100 },
      { tradeDate: "2026-12-04", close: 110 },
    ],
  },
};

describe("computePortfolio — buys only", () => {
  const txns = [
    tx("buy", "BDO.PS", "2026-01-05", 100, 100),
    tx("buy", "BDO.PS", "2026-06-01", 100, 110),
    tx("buy", "MISSING.PS", "2026-06-01", 10, 50),
  ];
  const r = computePortfolio(txns, market);
  const bdo = r.holdings.find((h) => h.ticker === "BDO.PS")!;

  it("adds buying fees to cost and averages across buys", () => {
    expect(bdo.shares).toBe(200);
    expect(bdo.cost).toBeCloseTo(10_000 + buyFeePhp(10_000) + 11_000 + buyFeePhp(11_000), 6);
    expect(bdo.avgCostPerShare).toBeCloseTo(bdo.cost / 200, 6);
    expect(r.totals.invested).toBeCloseTo(bdo.cost + buyCost({ shares: 10, price: 50 }), 6);
  });

  it("values holdings after selling fees and tax", () => {
    expect(bdo.value).toBe(24_000);
    expect(bdo.valueAfterSale).toBeCloseTo(24_000 - sellFeePhp(24_000), 6);
    expect(bdo.gainPhp).toBeCloseTo(bdo.valueAfterSale! - bdo.cost, 6);
  });

  it("credits dividends only to shares held before each ex-date, net of tax", () => {
    // March: 100 shares; September: 200 shares.
    expect(bdo.dividendsEarned).toBeCloseTo((100 * 1.1 + 200 * 1.1) * 0.9, 6);
  });

  it("lists declared future dividends with the expected payout", () => {
    expect(r.upcoming).toEqual([
      {
        ticker: "BDO.PS",
        exDate: "2026-12-20",
        paymentDate: "2027-01-05",
        shares: 200,
        amountPerShare: 1.1,
        expectedNet: 200 * 1.1 * 0.9,
      },
    ]);
  });

  it("leaves unpriced holdings out of returns instead of counting them as losses", () => {
    expect(r.holdings.find((h) => h.ticker === "MISSING.PS")!.value).toBeNull();
    expect(r.totals.missingPrices).toEqual(["MISSING.PS"]);
    expect(r.totals.totalReturnPhp).toBeCloseTo(
      bdo.valueAfterSale! + bdo.dividendsEarned - bdo.cost,
      6,
    );
    expect(r.totals.totalReturnPct).toBeCloseTo((r.totals.totalReturnPhp / bdo.cost) * 100, 6);
  });

  it("compares with the same pesos in the fund on the same days", () => {
    const b = computePortfolio(txns.slice(0, 2), market).benchmark!;
    expect(b.ticker).toBe("FMETF.PS");
    // Both buys at 100, now 110: about +10% less fees each way.
    expect(b.totalReturnPct).toBeGreaterThan(9);
    expect(b.totalReturnPct).toBeLessThan(10);
  });

  it("drops the comparison when a trade predates the fund's history", () => {
    expect(computePortfolio([tx("buy", "BDO.PS", "2020-01-01", 10, 100)], market).benchmark).toBeNull();
  });

  it("uses the previous close for a trade dated on a non-trading day", () => {
    expect(computePortfolio([tx("buy", "BDO.PS", "2026-01-10", 100, 100)], market).benchmark).not.toBeNull();
  });
});

describe("computePortfolio — sells", () => {
  const buy1 = tx("buy", "BDO.PS", "2026-01-05", 100, 100);
  const buy2 = tx("buy", "BDO.PS", "2026-06-01", 100, 110);
  const sell = tx("sell", "BDO.PS", "2026-07-01", 50, 130);
  const r = computePortfolio([buy1, buy2, sell], market);
  const bdo = r.holdings[0]!;
  const avg = (buyCost(buy1) + buyCost(buy2)) / 200;

  it("realizes the gain against average cost, after selling fees and tax", () => {
    expect(r.sales).toHaveLength(1);
    const s = r.sales[0]!;
    expect(s.proceeds).toBeCloseTo(6_500 - sellFeePhp(6_500), 6);
    expect(s.costBasis).toBeCloseTo(avg * 50, 6);
    expect(s.gainPhp).toBeCloseTo(s.proceeds - s.costBasis, 6);
    expect(r.totals.realizedPhp).toBeCloseTo(s.gainPhp, 6);
  });

  it("keeps the average cost of the remaining shares", () => {
    expect(bdo.shares).toBe(150);
    expect(bdo.avgCostPerShare).toBeCloseTo(avg, 6);
  });

  it("stops crediting dividends on sold shares after the sale", () => {
    // March: 100 held. September (after selling 50 in July): 150.
    expect(bdo.dividendsEarned).toBeCloseTo((100 * 1.1 + 150 * 1.1) * 0.9, 6);
  });

  it("sums unrealized, realized and dividends into the total return", () => {
    const t = r.totals;
    expect(t.totalReturnPhp).toBeCloseTo(t.unrealizedPhp + t.realizedPhp + t.dividendsEarned, 6);
    expect(t.totalReturnPct).toBeCloseTo((t.totalReturnPhp / t.invested) * 100, 6);
  });

  it("closes a position fully, keeping its sale and dividends in the totals", () => {
    const closed = computePortfolio(
      [buy1, tx("sell", "BDO.PS", "2026-10-01", 100, 125)],
      market,
    );
    expect(closed.holdings).toEqual([]);
    expect(closed.totals.openCost).toBe(0);
    expect(closed.totals.dividendsEarned).toBeCloseTo(2 * 100 * 1.1 * 0.9, 6);
    expect(closed.upcoming).toEqual([]);
    expect(closed.totals.totalReturnPhp).toBeCloseTo(
      sellProceeds({ shares: 100, price: 125 }) - buyCost(buy1) + closed.totals.dividendsEarned,
      6,
    );
  });

  it("takes the sale proceeds out of the fund comparison too", () => {
    // Buy ₱10k at 100, sell everything at 150 while the fund is flat at 100:
    // the fund keeps what wasn't taken out and goes negative on the extra.
    const m = { ...market, benchmark: { ticker: "FMETF.PS", bars: [{ tradeDate: "2026-01-05", close: 100 }] } };
    const b = computePortfolio(
      [tx("buy", "BDO.PS", "2026-01-05", 100, 100), tx("sell", "BDO.PS", "2026-01-05", 100, 150)],
      m,
    ).benchmark!;
    // Flat fund, money in and out: the comparison only loses its fees.
    expect(b.totalReturnPct).toBeLessThan(0);
    expect(b.totalReturnPct).toBeGreaterThan(-2);
  });
});

describe("checkTransactions", () => {
  it("accepts sells covered by earlier (or same-day) buys", () => {
    expect(
      checkTransactions([
        tx("buy", "BDO.PS", "2026-01-05", 100, 100),
        tx("sell", "BDO.PS", "2026-01-05", 100, 101),
      ]),
    ).toBeNull();
  });

  it("names the first sell that sells more than is held", () => {
    expect(
      checkTransactions([
        tx("buy", "BDO.PS", "2026-02-01", 100, 100),
        tx("sell", "BDO.PS", "2026-01-15", 50, 100),
      ]),
    ).toBe("On 2026-01-15 you'd be selling 50 BDO but only hold 0.");
  });
});

describe("validateFields", () => {
  const today = "2026-12-06";
  const ok = { side: "buy" as const, ticker: "bdo.ps", date: "2026-03-02", shares: "100", price: "120.5" };

  it("normalizes a valid trade", () => {
    expect(validateFields(ok, today)).toEqual({
      ok: true,
      value: { side: "buy", ticker: "BDO.PS", date: "2026-03-02", shares: 100, price: 120.5 },
    });
  });

  it.each([
    [{ ticker: "" }, "Pick a stock"],
    [{ ticker: "NOPE.PS" }, "Pick a stock"],
    [{ date: "" }, "Enter the date you bought"],
    [{ date: "", side: "sell" as const }, "Enter the date you sold"],
    [{ date: "2026-12-07" }, "future"],
    [{ shares: "0" }, "whole number"],
    [{ shares: "10.5" }, "whole number"],
    [{ price: "" }, "price"],
    [{ price: "0" }, "price"],
  ])("rejects %o", (patch, message) => {
    const result = validateFields({ ...ok, ...patch }, today);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(message);
  });
});

describe("backup", () => {
  const today = "2026-12-06";
  const txns = [
    tx("buy", "BDO.PS", "2026-01-05", 100, 100),
    tx("sell", "BDO.PS", "2026-03-01", 40, 120),
  ];

  it("round-trips through export and import, without ids", () => {
    const parsed = parseBackup(toBackupJson(txns, "2026-12-06T00:00:00Z"), today);
    expect(parsed).toEqual({
      ok: true,
      value: txns.map(({ side, ticker, date, shares, price }) => ({ side, ticker, date, shares, price })),
    });
  });

  it.each([
    ["not json", "isn't a StockLens portfolio backup"],
    [JSON.stringify({ format: "other", version: 1, transactions: [] }), "isn't a StockLens"],
    [JSON.stringify({ format: "stocklens-portfolio", version: 9, transactions: [] }), "newer version"],
    [
      JSON.stringify({
        format: "stocklens-portfolio",
        version: 1,
        transactions: [{ side: "hold", ticker: "BDO.PS", date: "2026-01-05", shares: 1, price: 1 }],
      }),
      'Trade 1: side must be "buy" or "sell"',
    ],
    [
      JSON.stringify({
        format: "stocklens-portfolio",
        version: 1,
        transactions: [{ side: "sell", ticker: "BDO.PS", date: "2026-01-05", shares: 1, price: 1 }],
      }),
      "only hold 0",
    ],
  ])("rejects %s", (text, message) => {
    const parsed = parseBackup(text, today);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain(message);
  });
});

describe("migratePortfolioState", () => {
  it("turns v1 buys into buy transactions", () => {
    const buy = { id: "a", ticker: "BDO.PS", date: "2026-01-05", shares: 100, price: 100 };
    expect(migratePortfolioState({ buys: [buy] }, 1)).toEqual({
      transactions: [{ ...buy, side: "buy" }],
    });
  });

  it("leaves current state alone", () => {
    const state = { transactions: [] };
    expect(migratePortfolioState(state, 2)).toBe(state);
  });
});
