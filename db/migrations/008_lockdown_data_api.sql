-- Close Supabase's Data API (PostgREST/GraphQL) on the public schema.
--
-- StockLens never uses the Data API: the app and every ingest job connect
-- over DATABASE_URL as `postgres`, the owner of every table (owners bypass
-- RLS), and the forecasts snapshot goes through Supabase Storage, which
-- this doesn't touch. But the project's default privileges granted `anon`
-- and `authenticated` full read/write/delete on each new table, so anyone
-- holding the project's public anon key could read, rewrite or truncate
-- market data and the rate-limit table.
--
-- Idempotent; safe to re-run after adding tables.

BEGIN;

-- 1. Existing objects.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;

-- 2. Future objects created by `postgres` (migrations run as postgres).
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- 3. Defence in depth: RLS on with no policies denies the API roles even
-- if a grant comes back. `postgres` owns these tables and service_role
-- has BYPASSRLS, so neither the app nor ingest is affected.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END $$;

COMMIT;
