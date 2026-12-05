-- One row per cash/stock dividend event from PSE EDGE's Dividends and
-- Rights page (scripts/market/pse-edge-fundamentals.ts parseDividendEvents),
-- kept with its ex-date so the cost-averaging planner can credit dividends
-- on the right day. fundamentals_latest.dividend_per_share_ttm stays as the
-- quick TTM figure; this is the history behind it.
-- Apply via: psql $DATABASE_URL -f db/migrations/007_dividend_events.sql

CREATE TABLE IF NOT EXISTS market_dividends (
  symbol TEXT NOT NULL,
  ex_date DATE NOT NULL,
  -- COMMON, or the preferred share's own code (e.g. JFCPB)
  security_type TEXT NOT NULL,
  -- CASH or STOCK, as EDGE labels it (upper-cased)
  dividend_type TEXT NOT NULL,
  -- Pesos per share for CASH; null when EDGE's rate isn't a peso amount
  -- (stock dividends are percentages, e.g. "20%")
  amount_per_share NUMERIC(18, 6),
  rate_text TEXT NOT NULL,
  record_date DATE,
  payment_date DATE,
  as_of TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (symbol, ex_date, security_type, dividend_type)
);

CREATE INDEX IF NOT EXISTS market_dividends_symbol_ex_date_idx
  ON market_dividends (symbol, ex_date);

-- Not for Supabase's Data API (anon/authenticated); the app reads over
-- DATABASE_URL only. See db/sql/lockdown-data-api.sql.
REVOKE ALL ON TABLE market_dividends FROM anon, authenticated;
