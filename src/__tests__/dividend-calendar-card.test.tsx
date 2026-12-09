import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DividendCalendarCard } from "@/components/portfolio/dividend-calendar-card";
import { dividendCalendar } from "@/lib/portfolio/dividend-calendar";

const txns = [
  { id: "1", side: "buy" as const, ticker: "BDO.PS", date: "2026-01-05", shares: 1000, price: 140 },
];

describe("DividendCalendarCard", () => {
  it("shows totals, yield on cost and each payment by month", () => {
    const calendar = dividendCalendar(
      txns,
      {
        "BDO.PS": [
          { exDate: "2026-03-12", paymentDate: "2026-03-26", amountPerShare: 1 },
          { exDate: "2026-12-01", paymentDate: "2026-12-20", amountPerShare: 1.1 },
        ],
      },
      "2026-12-09",
    );
    render(<DividendCalendarCard calendar={calendar} openCost={140_000} />);

    expect(screen.getByText("₱1,890")).toBeTruthy(); // 990 paying + 900 estimate
    expect(screen.getByText("1.4%")).toBeTruthy(); // 1,890 / 140,000
    expect(screen.getByRole("heading", { name: /December 2026/ })).toBeTruthy();
    expect(screen.getByText("Being paid")).toBeTruthy();
    expect(screen.getByText(/went ex Dec 1 · paid Dec 20/)).toBeTruthy();
    expect(screen.getByText(/around Mar 26, if it repeats/)).toBeTruthy();
    expect(screen.getByText("≈ ₱900")).toBeTruthy();
  });

  it("says so when nothing is coming", () => {
    render(<DividendCalendarCard calendar={dividendCalendar(txns, {}, "2026-12-09")} openCost={140_000} />);
    expect(screen.getByText(/None of your stocks has a dividend declared/)).toBeTruthy();
  });
});
