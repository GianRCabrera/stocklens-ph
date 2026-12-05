import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SignalRealityCheck } from "@/components/stock/signal-reality-check";
import { SignalBadge } from "@/components/ui/signal-badge";
import type { NetStats } from "@/lib/signal/realistic-backtest";
import { verdictKind } from "@/lib/signal/reality-format";
import { getSignalRealitySummary, type SignalRealitySummary } from "@/lib/signal/reality-summary";

afterEach(cleanup);

function stats(o: Partial<NetStats> = {}): NetStats {
  return {
    count: 1675,
    grossAvgPct: -0.34,
    netAvgPct: -1.22,
    netMedianPct: -1.19,
    netWinRatePct: 37,
    excessVsBenchmarkPct: -1.03,
    netAvgExTop5Pct: -2.04,
    ...o,
  };
}

const summary: SignalRealitySummary = {
  generatedAt: "2026-12-06T14:00:00.000Z",
  horizonDays: 7,
  feesPct: 0.69,
  minValuePhp: 10_000_000,
  all: stats(),
  liquid: stats(),
  firstHalf: { ...stats(), from: "2025-08-06", to: "2026-03-29" },
  secondHalf: { ...stats(), from: "2026-03-29", to: "2026-11-24" },
  byConfidence: [],
  verdict:
    "NO EDGE: after costs, liquid BUYs did not beat holding the PSEi (or the typical trade lost money).",
};

describe("SignalBadge", () => {
  it.each([
    ["buy", "Models lean up", /text-trend-up/],
    ["hold", "Neutral", /text-trend-mixed/],
    ["avoid", "Models lean down", /text-trend-down/],
  ] as const)("%s renders %s, not a buy/sell instruction", (action, label, cls) => {
    render(<SignalBadge action={action} />);
    const badge = screen.getByText(label);
    expect(badge.className).toMatch(cls);
    expect(screen.queryByText(/^(Buy|Avoid)$/)).toBeNull();
  });
});

describe("verdict helpers", () => {
  it.each([
    ["EDGE: liquid BUYs beat ...", "edge"],
    ["INCONSISTENT: liquid BUYs ...", "inconsistent"],
    ["NO EDGE: after costs ...", "no-edge"],
    ["INCONCLUSIVE: too few ...", "inconclusive"],
  ] as const)("%s → %s", (text, kind) => {
    expect(verdictKind(text)).toBe(kind);
  });
});

describe("SignalRealityCheck", () => {
  it("shows the market-wide net result and verdict", () => {
    render(<SignalRealityCheck summary={summary} stock={null} />);
    expect(screen.getByText("No edge after costs")).toBeTruthy();
    expect(screen.getByText("-1.22%")).toBeTruthy();
    expect(screen.getByText("-1.03%")).toBeTruthy();
    expect(screen.getByText(/1,675 past/)).toBeTruthy();
    expect(screen.getByText(/worse than just holding the index/)).toBeTruthy();
    expect(screen.queryByText("This stock, past year")).toBeNull();
  });

  it("shows this stock's calls and flags small samples", () => {
    render(
      <SignalRealityCheck
        summary={summary}
        stock={{ ...stats({ count: 12, netAvgPct: 0.5, excessVsBenchmarkPct: 0.2 }), horizonDays: 7 }}
      />,
    );
    expect(screen.getByText("This stock, past year")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("+0.50%")).toBeTruthy();
    expect(screen.getByText(/Too few calls to judge/)).toBeTruthy();
  });
});

describe("committed signal-reality.json", () => {
  it("has the shape the panel reads", () => {
    const s = getSignalRealitySummary();
    expect(typeof s.generatedAt).toBe("string");
    expect(s.liquid.count).toBeGreaterThan(0);
    expect(["edge", "inconsistent", "no-edge", "inconclusive"]).toContain(
      verdictKind(s.verdict),
    );
  });
});
