import { expect, test } from "@playwright/test";

test.describe("smoke", () => {
  test("dashboard loads with search", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(
      page.getByRole("button", { name: /Search Philippine stock ticker/i }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Analyze Stock" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /browse all \d+ stocks/i }),
    ).toBeVisible();
  });

  test("stocks browse page filters and navigates to analysis", async ({
    page,
  }) => {
    await page.goto("/stocks");
    await expect(
      page.getByRole("heading", { name: "All stocks" }),
    ).toBeVisible();
    await page.getByRole("searchbox", { name: "Search stocks" }).fill("MBT");
    await expect(page.getByRole("cell", { name: "MBT.PS" })).toBeVisible();
    await page.getByRole("link", { name: "Analyze" }).first().click();
    // The stock page renders on the server; allow for a slow CI machine.
    await expect(page).toHaveURL(/\/stock\/mbt/, { timeout: 15_000 });
    // The URL changes before the list unmounts; wait for the stock page's
    // own heading so its "MBT.PS" isn't confused with the list's.
    await expect(page.getByRole("heading", { level: 1, name: /Metropolitan/ })).toBeVisible();
    await expect(page.getByText("MBT.PS")).toBeVisible();
  });

  test("stocks page filters by sector query param", async ({ page }) => {
    await page.goto("/stocks?sector=Financials");
    await expect(
      page.getByRole("heading", { name: "All stocks" }),
    ).toBeVisible();
    const rows = page.locator("tbody tr");
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < Math.min(count, 5); i++) {
      await expect(rows.nth(i)).toContainText("Financials");
    }
  });

  test("stock page loads full analysis for a non-blue-chip ticker", async ({
    page,
  }) => {
    // As of the technical-analysis/forecasts pipeline, full analysis renders
    // for every listed ticker (not just blue-chip demo seeds) — this pins
    // that AAA.PS, a non-demo ticker, gets the same treatment as BDO.
    await page.goto("/stock/aaa");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      /Asia Amalgamated/i,
    );
    await expect(page.getByText("AAA.PS")).toBeVisible();
    // "Technical" is the default active tab on the stock page.
    await expect(page.getByText("Technical Analysis", { exact: true })).toBeVisible();
    // The forecast price chart lives under the "Forecast" tab.
    await page.getByRole("tab", { name: "Forecast" }).click();
    await expect(
      page.getByRole("img", { name: /Price chart for AAA\.PS/i }),
    ).toBeVisible();
  });

  test("stocks directory shows neutral flat change without plus sign", async ({
    page,
  }) => {
    await page.goto("/stocks");
    await page.getByRole("searchbox", { name: "Search stocks" }).fill("AAA");
    const changeCell = page.getByRole("cell", { name: "0.0%" }).first();
    await expect(changeCell).toBeVisible();
    await expect(changeCell).not.toHaveClass(/text-trend-up/);
    await expect(changeCell).not.toHaveText("+0.0%");
  });

  test("stock analysis page loads for BDO", async ({ page }) => {
    await page.goto("/stock/bdo");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/BDO/i);
    await expect(page.getByText("BDO.PS")).toBeVisible();
    // The forecast price chart lives under the "Forecast" tab.
    await page.getByRole("tab", { name: "Forecast" }).click();
    await expect(
      page.getByRole("img", {
        name: /Price chart for BDO\.PS/i,
      }),
    ).toBeVisible();
  });

  // Regression coverage for a bug where this page rendered a bundled static
  // demo array regardless of provider/data source, so it never reflected
  // live forecasts even when the DB-backed pipeline had fresh data. The page
  // must now come from getForecastsData() and render whatever it returns —
  // pinning the summary/table/tab wiring here catches a future revert back
  // to a hardcoded import even in environments where the underlying numbers
  // happen to match the old demo values.
  test("forecasts page loads data through the market provider and all tabs render", async ({
    page,
  }) => {
    await page.goto("/forecasts");
    await expect(page.getByRole("heading", { name: "Forecasts" })).toBeVisible();

    await expect(page.getByText("Total Forecasts Today")).toBeVisible();
    const totalToday = await page
      .locator("text=Total Forecasts Today")
      .locator("xpath=../../..")
      .getByText(/^\d+$/)
      .innerText();
    expect(Number(totalToday)).toBeGreaterThan(0);

    await expect(page.getByText(/Last updated: /)).toBeVisible();
    await expect(page.getByText("Average Model Accuracy")).toBeVisible();
    await expect(page.getByText("Projected Upward Forecasts")).toBeVisible();

    // "All Forecasts" is the default tab.
    await expect(page.getByRole("cell", { name: /\.PS$/ }).first()).toBeVisible();

    await page.getByRole("tab", { name: "Projected Upward" }).click();
    await expect(page.getByText(/stocks? with projected upward movement/)).toBeVisible();

    await page.getByRole("tab", { name: "Projected Downward" }).click();
    await expect(page.getByText(/stocks? with projected downward movement/)).toBeVisible();

    await page.getByRole("tab", { name: "Model Performance" }).click();
    await expect(
      page.getByText("Model Performance Comparison", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("row", { name: /Naive Baseline/ })).toBeVisible();
    await expect(page.getByText("Key Insights")).toBeVisible();
    // The insight names whichever model actually scored best — it must not
    // be hardcoded to a fixed model/percentage regardless of the data.
    await expect(
      page.getByText(/model currently has the strongest average directional accuracy/),
    ).toBeVisible();
  });

  // CI runs in static mode, which has no multi-year price history, so the
  // planner renders its form plus the "needs live data" state.
  test("planner page renders the form and its data state", async ({ page }) => {
    await page.goto("/planner");
    await expect(
      page.getByRole("heading", { name: "Cost-Averaging Planner" }),
    ).toBeVisible();
    await expect(page.getByLabel("Every month (₱)")).toHaveValue("5000");
    await expect(page.getByRole("button", { name: "3 years ago" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("switch", { name: "Reinvest dividends" })).toBeVisible();
    await expect(
      page
        .getByText(/needs years of live price history/)
        .or(page.getByText(/a month in BDO\.PS/)),
    ).toBeVisible({ timeout: 15_000 });
  });

  test("dividends page renders its data state", async ({ page }) => {
    await page.goto("/dividends");
    await expect(page.getByRole("heading", { name: "Dividend Income" })).toBeVisible();
    await expect(
      page
        .getByText(/needs the live database/)
        .or(page.getByText("Who paid in the past 12 months")),
    ).toBeVisible();
  });

  test("planner opens on the stock given in ?ticker=", async ({ page }) => {
    await page.goto("/planner?ticker=tel");
    await expect(page.getByRole("combobox").or(page.locator("#planner-ticker"))).toContainText(
      "TEL.PS",
    );
  });

  test("portfolio records buys and sells, guards removals, and backs up", async ({ page }) => {
    await page.goto("/portfolio");
    await expect(page.getByRole("heading", { name: "Portfolio", exact: true })).toBeVisible();
    await expect(page.getByText(/No holdings yet/)).toBeVisible();

    async function trade(side: "Buy" | "Sell", date: string, shares: string, price: string) {
      await page.getByRole("button", { name: side, exact: true }).click();
      await page.locator("#portfolio-ticker").click();
      await page.getByPlaceholder("Filter by ticker or company...").fill("BDO Unibank");
      await page.getByRole("option", { name: /BDO\.PS/ }).first().click();
      await page.getByLabel(side === "Buy" ? "Bought on" : "Sold on").fill(date);
      await page.getByLabel("Shares").fill(shares);
      await page.getByLabel("Price per share (₱)").fill(price);
      await page.getByRole("button", { name: `Add ${side.toLowerCase()}` }).click();
    }

    await trade("Buy", "2026-01-05", "100", "120");
    // ₱12,000 + 0.25% commission (₱30) + VAT + PSE/SCCP fees = ₱12,035.40.
    await expect(page.getByText("₱12,035", { exact: true })).toBeVisible();

    // Selling more than is held is refused.
    await trade("Sell", "2026-02-02", "500", "130");
    await expect(page.getByText(/only hold 100/)).toBeVisible();

    await trade("Sell", "2026-02-02", "40", "130");
    await expect(page.getByText("Sold", { exact: true })).toBeVisible();
    // ₱35.40 + ₱23.18 fees + ₱5.20 sales tax; the ₱5,200 sale paid the ₱20 minimum.
    await expect(page.getByText("What trading has cost you")).toBeVisible();
    await expect(page.getByText("₱64", { exact: true })).toBeVisible();
    await expect(page.getByText(/1 of your trades was under ₱8,000/)).toBeVisible();

    // The buy can't go while the sell depends on it.
    await page.getByRole("button", { name: /Remove BDO buy/ }).click();
    await expect(page.getByText(/Remove the later sell first/)).toBeVisible();

    // Export, clear, import back.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export backup" }).click(),
    ]);
    const backupPath = await download.path();
    await page.getByRole("button", { name: /Remove BDO sell/ }).click();
    await page.getByRole("button", { name: /Remove BDO buy/ }).click();
    await expect(page.getByText(/No holdings yet/)).toBeVisible();

    await page.getByLabel("Backup file to import").setInputFiles(backupPath);
    await expect(page.getByText("Loaded 2 trades.")).toBeVisible();
    await expect(page.getByText("Sold", { exact: true })).toBeVisible();
  });

  test("portfolio imports a broker CSV after checking its columns", async ({ page }) => {
    await page.goto("/portfolio");
    const csv = [
      "Trade History",
      "Trans Date,Action,Stock Code,Qty,Gross Amount",
      "01/05/2026,BUY,BDO,100,12000",
      "02/10/2026,Cash Dividend,BDO,,100",
      "03/02/2026,SELL,BDO,40,5200",
    ].join("\n");
    await page.getByLabel("Broker CSV file to import").setInputFiles({
      name: "trades.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    // No price column: the total amount stands in, and the user is told so.
    await expect(page.getByLabel("Price per share", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Total amount")).toHaveValue("4");
    await expect(page.getByText(/2 new trades · 1 not trades \(skipped\)/)).toBeVisible();
    await expect(page.getByRole("cell", { name: "₱130.00" })).toBeVisible();

    await page.getByRole("button", { name: "Add 2 trades" }).click();
    await expect(page.getByText("Added 2 trades from trades.csv.")).toBeVisible();
    await expect(page.getByText("Sold", { exact: true })).toBeVisible();

    // The same file again adds nothing.
    await page.getByLabel("Broker CSV file to import").setInputFiles({
      name: "trades.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await expect(page.getByText(/0 new trades · 2 already in your portfolio/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add 0 trades" })).toBeDisabled();
  });

  test("mobile More menu reaches pages outside the bottom bar", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await nav.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Dividends" }).click();
    await expect(page).toHaveURL(/\/dividends$/);
    await expect(page.getByRole("heading", { name: "Dividend Income" })).toBeVisible();
  });

  test("planner goal tab checks its inputs and renders its data state", async ({ page }) => {
    await page.goto("/planner?mode=goal");
    await expect(page.getByRole("tab", { name: "A goal" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByLabel("Goal (₱)")).toHaveValue("1,000,000");
    await expect(
      page
        .getByText(/goal planner needs years of live price history/)
        .or(page.getByText("If returns are typical")),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByLabel("In how many years").fill("0");
    await expect(page.getByText("Years must be between 1 and 40.")).toBeVisible();
    await page.getByLabel("In how many years").fill("5");
    await page.getByLabel("Already invested (₱)").fill("2000000");
    await expect(page.getByText("You already have the goal amount.")).toBeVisible();
  });

  test("planner mix tab checks weights and renders its data state", async ({ page }) => {
    await page.goto("/planner?mode=mix");
    await expect(page.getByRole("tab", { name: "A mix" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Total 100%")).toBeVisible();
    await expect(
      page
        .getByText(/needs years of live price history/)
        .or(page.getByText("Three ways to buy the same mix")),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByLabel("Share of stock 1, percent").fill("40");
    await expect(page.getByText("Shares add up to 90%, not 100%.")).toBeVisible();

    await page.getByRole("button", { name: "Add a stock" }).click();
    await expect(page.getByText("Pick a stock for every row.")).toBeVisible();
    await page.getByRole("button", { name: "Remove stock 4" }).click();
    await expect(page.getByText("Shares add up to 90%, not 100%.")).toBeVisible();
  });
});
