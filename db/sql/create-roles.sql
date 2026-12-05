-- Run in Supabase SQL Editor (adjust passwords before production).
-- See db/README.md and db/DSS-OPS.md
--
-- Not in use: production connects as `postgres`. Migration 008 enabled RLS on
-- every public table, so these roles (not owners, no BYPASSRLS) would see no
-- rows until you add policies, e.g.
--   CREATE POLICY ingest_all ON market_bars_daily TO stocklens_ingest USING (true) WITH CHECK (true);

-- Writer: cron ingest
CREATE ROLE stocklens_ingest WITH LOGIN PASSWORD 'REPLACE_ME_INGEST';
GRANT USAGE ON SCHEMA public TO stocklens_ingest;
GRANT SELECT, INSERT, UPDATE, DELETE ON market_quotes_latest TO stocklens_ingest;
GRANT SELECT, INSERT, UPDATE, DELETE ON market_bars_daily TO stocklens_ingest;

-- Reader: Next.js app on DSS
CREATE ROLE stocklens_readonly WITH LOGIN PASSWORD 'REPLACE_ME_READONLY';
GRANT USAGE ON SCHEMA public TO stocklens_readonly;
GRANT SELECT ON market_quotes_latest, market_bars_daily TO stocklens_readonly;
