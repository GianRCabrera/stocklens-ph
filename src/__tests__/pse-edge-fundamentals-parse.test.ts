import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  convertForeignAmounts,
  crossViaUsd,
  fxRateOnOrBefore,
} from "../../scripts/market/fx";
import {
  parseDividendAmount,
  parseDividendEvents,
  parseDividendRate,
  parseDividendPerShareTtm,
  parseFinancialTables,
  parseTableRows,
} from "../../scripts/market/pse-edge-fundamentals";

const bdoHtml = readFileSync(
  join(process.cwd(), "scripts/fixtures/pse-edge-17q-bdo-sample.html"),
  "utf8",
);
const jfcHtml = readFileSync(
  join(process.cwd(), "scripts/fixtures/pse-edge-17q-jfc-sample.html"),
  "utf8",
);
const bdoDividendsHtml = readFileSync(
  join(process.cwd(), "scripts/fixtures/pse-edge-dividends-bdo-sample.html"),
  "utf8",
);
const jfcDividendsHtml = readFileSync(
  join(process.cwd(), "scripts/fixtures/pse-edge-dividends-jfc-sample.html"),
  "utf8",
);

describe("parseTableRows", () => {
  it("extracts cell text per row, stripping tags and embedded <br/>", () => {
    const rows = parseTableRows(
      "<tr><th>Earnings/(Loss) Per Share<br />(Basic)</th><td>3.86</td></tr>",
    );
    expect(rows).toEqual([["Earnings/(Loss) Per Share (Basic)", "3.86"]]);
  });
});

describe("parseFinancialTables", () => {
  it("parses BDO's filing (units: Phil. Peso in Millions)", () => {
    const result = parseFinancialTables(bdoHtml, "bdo");
    expect(result).toEqual({
      symbol: "BDO",
      periodEnded: "2026-06-30",
      totalAssets: 5_904_542_000_000,
      totalLiabilities: 5_248_640_000_000,
      stockholdersEquity: 655_902_000_000,
      bookValuePerShare: 121.78,
      grossRevenueYtd: 203_523_000_000,
      netIncomeYtd: 40_850_000_000,
      epsBasicTtm: 16.28,
      epsDilutedTtm: 16.2,
      dividendPerShareTtm: null,
    });
  });

  it("parses JFC's filing (units: PHP (In Thousands) — a different scale than BDO)", () => {
    const result = parseFinancialTables(jfcHtml, "jfc");
    expect(result).toEqual({
      symbol: "JFC",
      periodEnded: "2026-06-30",
      totalAssets: 290_796_281_000,
      totalLiabilities: 208_716_129_000,
      stockholdersEquity: 82_080_152_000,
      bookValuePerShare: 65.21,
      grossRevenueYtd: 163_618_324_000,
      netIncomeYtd: 4_927_530_000,
      epsBasicTtm: 8.71,
      epsDilutedTtm: 8.73,
      dividendPerShareTtm: null,
    });
  });

  it("returns null when the BS/IS tables are missing entirely", () => {
    expect(parseFinancialTables("<html><body>no tables here</body></html>", "xxx")).toBeNull();
  });

  it("treats a bare dash as a missing value, not zero", () => {
    // BDO's fixture has "Non-Operating Income" as " -" for every column —
    // not one of the parsed fields, but the same parseNumber path is
    // exercised via Gross Revenue/Net Income; assert indirectly that a
    // present dash elsewhere didn't corrupt adjacent parsed numbers.
    const result = parseFinancialTables(bdoHtml, "bdo");
    expect(result?.grossRevenueYtd).not.toBeNull();
    expect(result?.netIncomeYtd).not.toBeNull();
  });
});

describe("parseDividendPerShareTtm", () => {
  // BDO's fixture has 4 quarterly COMMON/Cash dividends of Php 1.10 each,
  // ex-dividend dated Sep 15 2025, Dec 22 2025, Mar 12 2026, Jun 08 2026 —
  // deliberately mixing the "Php 1.10" and "Php1.10" (no space) rate
  // formats actually seen across real filings.
  it("sums all four trailing-12-month dividends when as-of is after the most recent one", () => {
    expect(parseDividendPerShareTtm(bdoDividendsHtml, "2026-08-14")).toBeCloseTo(4.4, 5);
  });

  it("excludes dividends after the as-of date and before the trailing-12mo cutoff", () => {
    // As of Jan 1, 2026: Mar/Jun 2026 haven't happened yet (excluded), and
    // the trailing-12mo cutoff is Jan 1, 2025 (everything here still
    // qualifies) — should include only Sep 2025 + Dec 2025 = 2.20.
    expect(parseDividendPerShareTtm(bdoDividendsHtml, "2026-01-01")).toBeCloseTo(2.2, 5);
  });

  it("returns null when the dividends table is missing", () => {
    expect(parseDividendPerShareTtm("<html><body>none</body></html>", "2026-08-14")).toBeNull();
  });

  it("returns null (not 0) when no dividend falls in the trailing-12mo window", () => {
    expect(parseDividendPerShareTtm(bdoDividendsHtml, "2020-01-01")).toBeNull();
  });

  // Regression coverage: JFC's COMMON dividend rate omits "per share"
  // entirely ("Php1.33", not "Php1.33 per share") — a real format this
  // codebase's own scraper missed on first pass (silently dropped JFC's
  // real dividend before this fix). This fixture also mixes in JFCPB
  // (preferred-share) rows that must be excluded by the COMMON filter.
  it("parses JFC's rate format (no 'per share' suffix) and excludes preferred-share rows", () => {
    expect(parseDividendPerShareTtm(jfcDividendsHtml, "2026-08-14")).toBeCloseTo(3.44, 5);
  });
});

describe("parseDividendEvents", () => {
  it("keeps every BDO dividend with its dates, across both rate formats", () => {
    const events = parseDividendEvents(bdoDividendsHtml);
    expect(events).toHaveLength(4);
    expect(events.every((e) => e.securityType === "COMMON" && e.dividendType === "CASH")).toBe(
      true,
    );
    expect(events.map((e) => e.amountPerShare)).toEqual([1.1, 1.1, 1.1, 1.1]);
    expect(events[0]).toMatchObject({
      exDate: "2026-06-08",
      recordDate: "2026-06-09",
      paymentDate: "2026-06-22",
      rateText: "Php 1.10 per share",
    });
  });

  it("labels preferred-share dividends by their own code so callers can skip them", () => {
    const events = parseDividendEvents(jfcDividendsHtml);
    expect(events).toHaveLength(6);
    const common = events.filter((e) => e.securityType === "COMMON");
    expect(common.map((e) => [e.exDate, e.amountPerShare])).toEqual([
      ["2026-05-04", 1.33],
      ["2025-11-27", 2.11],
    ]);
    expect(events.filter((e) => e.securityType === "JFCPB")).toHaveLength(4);
  });

  it("returns no events when the table is missing", () => {
    expect(parseDividendEvents("<html><body>none</body></html>")).toEqual([]);
  });

  it("keeps stock dividends but without a peso amount", () => {
    const html = `<table class="list"><tr><td>COMMON</td><td>Stock</td><td>20%</td>
      <td>Jan 05, 2026</td><td>Jan 6, 2026</td><td>Feb 1, 2026</td><td>C1</td></tr></table>`;
    expect(parseDividendEvents(html)).toEqual([
      {
        securityType: "COMMON",
        dividendType: "STOCK",
        amountPerShare: null,
        foreignAmount: null,
        rateText: "20%",
        exDate: "2026-01-05",
        recordDate: "2026-01-06",
        paymentDate: "2026-02-01",
      },
    ]);
  });

  it("keeps a foreign-currency cash rate for the ingest to convert", () => {
    const html = `<table class="list"><tr><td>COMMON</td><td>Cash</td><td>CAD 0.485</td>
      <td>May 28, 2026</td><td>May 28, 2026</td><td>Jun 19, 2026</td><td>C1</td></tr></table>`;
    const [event] = parseDividendEvents(html);
    expect(event?.amountPerShare).toBeNull();
    expect(event?.foreignAmount).toEqual({ currency: "CAD", amount: 0.485 });
  });
});

describe("parseDividendRate", () => {
  it.each([
    ["Php 1.10 per share", 1.1],
    ["Php1.10 per share", 1.1],
    ["P46.00", 46],
    ["COMMON AT P1.98 PER SHARE", 1.98],
    ["Php/0.182", 0.182],
    ["P0.133/Share", 0.133],
    ["Twenty Five Centavos (P0.25)", 0.25],
    ["Philippine Pesos: Four centavos (0.04)", 0.04],
    ["0.63", 0.63],
    ["PhP 1,250.50", 1250.5],
    ["0.81 per share", 0.81],
    ["0.1240/share", 0.124],
    ["Thirty Centavos", 0.3],
    ["Sixty Centavos", 0.6],
    ["Twenty-Five Centavos per share", 0.25],
    ["One Peso and Fifty Centavos", 1.5],
    ["Two Pesos", 2],
  ])("%s → %s", (raw, expected) => {
    expect(parseDividendRate(raw)).toBeCloseTo(expected, 6);
  });

  it.each([
    "US Dollars 0.0228125 (US$0.0228125)",
    "$0.0114 per share (USD)",
    "CAD 0.485",
    "C$0.485",
    "Thirty",
    "Centavos",
    "Thirty Centavos for preferred holders",
    "1 IWAVE, INC. SHARE FOR EVERY 8155.5 DFNN INC. (DFNN) SHARES",
    "10% of par value",
    "",
  ])("%s → null", (raw) => {
    expect(parseDividendRate(raw)).toBeNull();
  });
});

describe("parseDividendAmount", () => {
  it.each([
    ["US Dollars 0.0228125 (US$0.0228125)", "USD", 0.0228125],
    ["$0.0114 per share (USD)", "USD", 0.0114],
    ["USD 0.05", "USD", 0.05],
    ["CAD 0.485", "CAD", 0.485],
    ["C$0.44", "CAD", 0.44],
    ["Php 1.10 per share", "PHP", 1.1],
    ["Thirty Centavos", "PHP", 0.3],
  ])("%s → %s %s", (raw, currency, amount) => {
    const parsed = parseDividendAmount(raw);
    expect(parsed?.currency).toBe(currency);
    expect(parsed?.amount).toBeCloseTo(amount, 8);
  });

  it.each(["US$", "CAD", "20%", ""])("%s → null", (raw) => {
    expect(parseDividendAmount(raw)).toBeNull();
  });
});

describe("foreign dividend conversion", () => {
  const usd = [
    { date: "2026-05-18", rate: 57 },
    { date: "2026-05-19", rate: 58 },
    { date: "2026-05-21", rate: 59 },
  ];

  it("uses the rate on or before the date", () => {
    expect(fxRateOnOrBefore(usd, "2026-05-17")).toBeNull();
    expect(fxRateOnOrBefore(usd, "2026-05-19")).toBe(58);
    expect(fxRateOnOrBefore(usd, "2026-05-20")).toBe(58);
    expect(fxRateOnOrBefore(usd, "2027-01-01")).toBe(59);
  });

  it("derives CAD/PHP through USD on shared dates", () => {
    expect(
      crossViaUsd(usd, [
        { date: "2026-05-18", rate: 1.425 },
        { date: "2026-05-21", rate: 1.475 },
      ]),
    ).toEqual([
      { date: "2026-05-18", rate: 40 },
      { date: "2026-05-21", rate: 40 },
    ]);
  });

  it("fills the peso amount and leaves others alone", () => {
    const base = {
      securityType: "COMMON",
      dividendType: "CASH",
      rateText: "",
      recordDate: null,
      paymentDate: null,
    };
    const out = convertForeignAmounts(
      [
        { ...base, exDate: "2026-05-20", amountPerShare: null, foreignAmount: { currency: "USD", amount: 0.0196 } },
        { ...base, exDate: "2026-05-20", amountPerShare: null, foreignAmount: { currency: "CAD", amount: 0.96 } },
        { ...base, exDate: "2026-05-20", amountPerShare: 1.1, foreignAmount: null },
      ],
      { USD: usd },
    );
    expect(out.map((e) => e.amountPerShare)).toEqual([1.1368, null, 1.1]);
  });
});
