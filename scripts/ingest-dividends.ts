/**
 * Dividend event history → market_dividends (db/migrations/007).
 * Run: npm run ingest:dividends
 * Flags: --symbols=BDO,JFC,... (allow-list), --verbose
 *
 * PSE EDGE's Dividends and Rights page only lists about the last year of
 * events, so this is meant to run regularly (weekly, via
 * dividends-refresh.yml): each run upserts what's currently listed and the
 * table accumulates history over time. One request per company.
 */
import "dotenv/config";

import { closeIngestPool, getIngestPool } from "./lib/db-ingest";
import { assertValidDatabaseUrl, loadMarketEnv } from "./lib/load-market-env";
import { loadCompanyIdBySymbol, loadIngestSymbols } from "./lib/universe-symbols";
import {
  fetchDividendsPageHtml,
  parseDividendEvents,
  type DividendEvent,
} from "./market/pse-edge-fundamentals";

const DELAY_MS = 300;
const CONCURRENCY = 3;

function parseSymbolsFilter(argv: string[]): Set<string> | null {
  const arg = argv.find((a) => a.startsWith("--symbols="));
  if (!arg) return null;
  return new Set(
    arg
      .split("=")[1]!
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  );
}

async function upsertEvents(symbol: string, events: DividendEvent[]): Promise<number> {
  if (events.length === 0) return 0;
  // Same key twice in one multi-row upsert is an error; last one wins.
  const byKey = new Map<string, DividendEvent>();
  for (const e of events) byKey.set(`${e.exDate}|${e.securityType}|${e.dividendType}`, e);
  const rows = [...byKey.values()];

  await getIngestPool().query(
    `INSERT INTO market_dividends
       (symbol, ex_date, security_type, dividend_type, amount_per_share,
        rate_text, record_date, payment_date, as_of)
     SELECT $1, ex_date, security_type, dividend_type, amount_per_share,
            rate_text, record_date, payment_date, NOW()
     FROM unnest($2::date[], $3::text[], $4::text[], $5::numeric[], $6::text[],
                 $7::date[], $8::date[])
       AS t(ex_date, security_type, dividend_type, amount_per_share, rate_text,
            record_date, payment_date)
     ON CONFLICT (symbol, ex_date, security_type, dividend_type) DO UPDATE SET
       amount_per_share = EXCLUDED.amount_per_share,
       rate_text = EXCLUDED.rate_text,
       record_date = EXCLUDED.record_date,
       payment_date = EXCLUDED.payment_date,
       as_of = EXCLUDED.as_of`,
    [
      symbol,
      rows.map((e) => e.exDate),
      rows.map((e) => e.securityType),
      rows.map((e) => e.dividendType),
      rows.map((e) => e.amountPerShare),
      rows.map((e) => e.rateText),
      rows.map((e) => e.recordDate),
      rows.map((e) => e.paymentDate),
    ],
  );
  return rows.length;
}

async function main(): Promise<void> {
  loadMarketEnv();
  assertValidDatabaseUrl();

  const verbose = process.argv.includes("--verbose");
  const filter = parseSymbolsFilter(process.argv);
  const companyIds = loadCompanyIdBySymbol();
  // PSEI is an index, not a filer.
  const symbols = loadIngestSymbols().filter(
    (s) => s !== "PSEI" && companyIds.has(s) && (!filter || filter.has(s)),
  );

  console.log(`Fetching dividend events for ${symbols.length} symbols...`);
  let next = 0;
  let written = 0;
  let withEvents = 0;
  let failed = 0;

  async function worker(): Promise<void> {
    while (next < symbols.length) {
      const symbol = symbols[next++]!;
      try {
        const html = await fetchDividendsPageHtml(companyIds.get(symbol)!, DELAY_MS);
        if (!html) {
          failed++;
          continue;
        }
        const n = await upsertEvents(symbol, parseDividendEvents(html));
        written += n;
        if (n > 0) withEvents++;
        if (verbose) console.log(`  ${symbol}: ${n} event(s)`);
      } catch (err) {
        failed++;
        if (verbose) console.warn(`  ${symbol}: failed (${(err as Error).message})`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  console.log(
    `Done. Upserted ${written} dividend events across ${withEvents} symbols (${failed} failed).`,
  );
  await closeIngestPool();
  // Most fetches failing means EDGE is down or blocking us, not "no dividends".
  if (failed > symbols.length / 2) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
