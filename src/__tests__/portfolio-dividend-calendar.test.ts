import { describe, expect, it } from "vitest";

import type { Transaction } from "@/lib/portfolio/compute";
import { dividendCalendar } from "@/lib/portfolio/dividend-calendar";

const ASOF = "2026-12-09";

const buy = (ticker: string, date: string, shares: number): Transaction => ({
  id: `${ticker}-${date}`,
  side: "buy",
  ticker,
  date,
  shares,
  price: 100,
});

const sell = (ticker: string, date: string, shares: number): Transaction => ({
  ...buy(ticker, date, shares),
  id: `${ticker}-${date}-s`,
  side: "sell",
});

describe("dividendCalendar", () => {
  it("lays 12 months out from the current one", () => {
    const cal = dividendCalendar([], {}, ASOF);
    expect(cal.months.map((m) => m.month)).toEqual([
      "2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05",
      "2027-06", "2027-07", "2027-08", "2027-09", "2027-10", "2027-11",
    ]);
    expect(cal.total).toBe(0);
  });

  it("splits paying, declared and estimated, net of 10% tax", () => {
    const txns = [buy("BDO.PS", "2026-01-05", 1000)];
    const cal = dividendCalendar(
      txns,
      {
        "BDO.PS": [
          // Paid already: no entry, but its estimate repeats next year.
          { exDate: "2026-03-12", paymentDate: "2026-03-26", amountPerShare: 1 },
          // Ex-date passed, paid later this month.
          { exDate: "2026-12-01", paymentDate: "2026-12-20", amountPerShare: 1.1 },
          // Declared for next month.
          { exDate: "2027-01-10", paymentDate: "2027-01-25", amountPerShare: 1.2 },
        ],
      },
      ASOF,
    );
    const all = cal.months.flatMap((m) => m.items);
    expect(all.map((i) => [i.status, i.month, i.net])).toEqual([
      ["paying", "2026-12", 990],
      ["declared", "2027-01", 1080],
      ["estimate", "2027-03", 900],
    ]);
    expect(cal.confirmed).toBeCloseTo(2070, 6);
    expect(cal.estimated).toBeCloseTo(900, 6);
  });

  it("drops an estimate once the matching dividend is declared", () => {
    const cal = dividendCalendar(
      [buy("TEL.PS", "2026-01-05", 10)],
      {
        "TEL.PS": [
          { exDate: "2026-03-01", paymentDate: "2026-03-20", amountPerShare: 50 },
          // Declared a couple of weeks off last year's date.
          { exDate: "2027-02-15", paymentDate: "2027-03-05", amountPerShare: 52 },
        ],
      },
      ASOF,
    );
    const all = cal.months.flatMap((m) => m.items);
    expect(all.map((i) => i.status)).toEqual(["declared"]);
    expect(all[0]!.net).toBeCloseTo(468, 6);
  });

  it("only counts shares held before each ex-date, and no estimates once sold", () => {
    const cal = dividendCalendar(
      [buy("ALI.PS", "2026-01-05", 500), sell("ALI.PS", "2026-11-01", 500), buy("SM.PS", "2026-12-05", 10)],
      {
        "ALI.PS": [
          { exDate: "2026-11-20", paymentDate: "2026-12-15", amountPerShare: 0.5 },
          { exDate: "2026-06-01", paymentDate: "2026-06-20", amountPerShare: 0.5 },
        ],
        // Ex-date a day after the buy: qualifies.
        "SM.PS": [{ exDate: "2026-12-06", paymentDate: "2026-12-30", amountPerShare: 10 }],
      },
      ASOF,
    );
    const all = cal.months.flatMap((m) => m.items);
    expect(all.map((i) => [i.ticker, i.status, i.shares])).toEqual([["SM.PS", "paying", 10]]);
  });

  it("nets Canadian issuers' dividends at 25%", () => {
    const cal = dividendCalendar(
      [buy("SLF.PS", "2026-01-05", 10)],
      { "SLF.PS": [{ exDate: "2027-02-24", paymentDate: "2027-03-31", amountPerShare: 44 }] },
      ASOF,
    );
    expect(cal.total).toBeCloseTo(330, 6); // 10 × 44 × 0.75
  });

  it("files a declared dividend without a payment date under its ex-date", () => {
    const cal = dividendCalendar(
      [buy("AC.PS", "2026-01-05", 10)],
      { "AC.PS": [{ exDate: "2027-04-02", paymentDate: null, amountPerShare: 3 }] },
      ASOF,
    );
    const april = cal.months.find((m) => m.month === "2027-04")!;
    expect(april.items).toHaveLength(1);
    expect(april.total).toBeCloseTo(27, 6);
  });
});

describe("dividendWithholdingRate", () => {
  it("is 10% for Philippine stocks and 25% for the Canadian insurers", async () => {
    const { dividendWithholdingRate } = await import("@/lib/market/pse-fees");
    expect(dividendWithholdingRate("BDO.PS")).toBe(0.1);
    expect(dividendWithholdingRate("SLF")).toBe(0.25);
    expect(dividendWithholdingRate("mfc.ps")).toBe(0.25);
  });
});
