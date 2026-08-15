import "dotenv/config";
import { sql } from "drizzle-orm";

import { ConfigError } from "../src/lib/env";
import { closeDb, getDb } from "../src/db";

/**
 * Post-ingest health check. Answers "did that actually work?" without needing
 * to poke at the database by hand.
 *
 *   npm run verify:catalog
 */

interface Check {
  label: string;
  value: string;
  status: "ok" | "warn" | "fail";
  note?: string;
}

async function main() {
  const db = await getDb();
  const checks: Check[] = [];

  const one = async <T>(query: ReturnType<typeof sql>): Promise<T> => {
    const rows = await db.execute(query);
    const list = (rows.rows ?? rows) as unknown as T[];
    return list[0];
  };

  // --- Size -----------------------------------------------------------------
  const totals = await one<{
    total: number;
    active: number;
    movies: number;
    series: number;
  }>(sql`
    select
      count(*)::int                                        as "total",
      count(*) filter (where is_active)::int               as "active",
      count(*) filter (where media_type = 'movie')::int    as "movies",
      count(*) filter (where media_type = 'tv')::int       as "series"
    from titles
  `);

  checks.push({
    label: "Titles",
    value: `${totals.total} total · ${totals.active} active · ${totals.movies} movies · ${totals.series} series`,
    status:
      totals.active === 0 ? "fail" : totals.active < 500 ? "warn" : "ok",
    note:
      totals.active === 0
        ? "Nothing ingested. Run: npm run ingest:catalog"
        : totals.active < 500
          ? "Smaller than the 5–10k target. Raise --pages if this was not a limited test run."
          : undefined,
  });

  // --- Availability ---------------------------------------------------------
  const noProvider = await one<{ count: number }>(sql`
    select count(*)::int as "count"
    from titles t
    where t.is_active
      and not exists (
        select 1 from title_providers tp
        where tp.title_id = t.id
          and tp.offer_type in ('flatrate', 'free', 'ads')
      )
  `);

  checks.push({
    label: "Active titles with no subscription offer",
    value: String(noProvider.count),
    status: noProvider.count === 0 ? "ok" : "fail",
    note:
      noProvider.count > 0
        ? "These should have been deactivated. Run: npm run refresh:providers"
        : undefined,
  });

  // --- TV runtime -----------------------------------------------------------
  // The season-1 fallback failing silently is the main way this goes wrong,
  // and it breaks the "total watch time" sort for most series.
  const tvRuntime = await one<{ missing: number; total: number }>(sql`
    select
      count(*) filter (where total_runtime_minutes is null)::int as "missing",
      count(*)::int                                             as "total"
    from titles
    where media_type = 'tv' and is_active
  `);

  const missingPct =
    tvRuntime.total > 0
      ? Math.round((tvRuntime.missing / tvRuntime.total) * 100)
      : 0;

  checks.push({
    label: "Series missing total watch time",
    value: `${tvRuntime.missing}/${tvRuntime.total} (${missingPct}%)`,
    status: missingPct > 25 ? "fail" : missingPct > 5 ? "warn" : "ok",
    note:
      missingPct > 5
        ? "TMDB's episode_run_time is often empty; the season-1 fallback may be failing."
        : undefined,
  });

  // --- Score enrichment -----------------------------------------------------
  const enrichment = await one<{
    withRt: number;
    withImdb: number;
    withImdbId: number;
    total: number;
  }>(sql`
    select
      count(*) filter (where rt_score is not null)::int    as "withRt",
      count(*) filter (where imdb_rating is not null)::int as "withImdb",
      count(*) filter (where imdb_id is not null)::int     as "withImdbId",
      count(*)::int                                        as "total"
    from titles where is_active
  `);

  const rtPct =
    enrichment.total > 0
      ? Math.round((enrichment.withRt / enrichment.total) * 100)
      : 0;

  // An empty catalog would make every downstream check scream about a
  // symptom of the one problem already reported above, so they stay quiet.
  const hasTitles = enrichment.total > 0;

  checks.push({
    label: "Rotten Tomatoes coverage",
    value: `${enrichment.withRt}/${enrichment.total} (${rtPct}%)`,
    status: !hasTitles ? "ok" : rtPct < 50 ? "warn" : "ok",
    note:
      hasTitles && rtPct < 50
        ? "OMDb backfill incomplete — expected on the free 1,000/day tier. " +
          "Run npm run ingest:ratings daily, or use a paid key."
        : undefined,
  });

  checks.push({
    label: "IMDb ids present (OMDb join key)",
    value: `${enrichment.withImdbId}/${enrichment.total}`,
    status: hasTitles && enrichment.withImdbId === 0 ? "fail" : "ok",
    note:
      hasTitles && enrichment.withImdbId === 0
        ? "Without these the ratings backfill can never run."
        : undefined,
  });

  // --- Integrity ------------------------------------------------------------
  const dupes = await one<{ count: number }>(sql`
    select count(*)::int as "count" from (
      select tmdb_id, media_type from titles
      group by tmdb_id, media_type having count(*) > 1
    ) d
  `);

  checks.push({
    label: "Duplicate titles",
    value: String(dupes.count),
    status: dupes.count === 0 ? "ok" : "fail",
    note: dupes.count > 0 ? "The ingest should be idempotent." : undefined,
  });

  // --- Per-service breakdown ------------------------------------------------
  const serviceRows = await db.execute(sql`
    select p.group_key as "service", count(distinct tp.title_id)::int as "count"
    from providers p
    join title_providers tp on tp.provider_id = p.id
    join titles t on t.id = tp.title_id
    where p.is_tracked and t.is_active
      and tp.offer_type in ('flatrate', 'free', 'ads')
    group by p.group_key
    order by count(distinct tp.title_id) desc
  `);
  const services = (serviceRows.rows ?? serviceRows) as unknown as Array<{
    service: string;
    count: number;
  }>;

  // --- Report ---------------------------------------------------------------
  const icon = { ok: "✓", warn: "!", fail: "✗" } as const;
  console.log();
  for (const c of checks) {
    console.log(`${icon[c.status]} ${c.label}: ${c.value}`);
    if (c.note) console.log(`  ${c.note}`);
  }

  console.log("\nTitles per service:");
  if (services.length === 0) {
    console.log("  (none)");
  } else {
    for (const s of services) {
      console.log(`  ${s.service.padEnd(16)} ${s.count}`);
    }
  }

  const failures = checks.filter((c) => c.status === "fail").length;
  console.log(
    failures === 0
      ? "\nCatalog looks healthy."
      : `\n${failures} problem(s) above need attention.`,
  );
  if (failures > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    // A missing credential is a setup problem; printing the stack buries the
    // one line that says what to do about it.
    if (err instanceof ConfigError) {
      console.error(`\n${err.message}`);
    } else {
      console.error(err);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    // PGlite holds the event loop open, so the connection must be closed or
    // the script never exits. But its WASM runtime resets process.exitCode on
    // close, which would silently turn a failed check into a green CI run —
    // so capture the intended code and restore it afterwards.
    const code = process.exitCode ?? 0;
    await closeDb();
    process.exitCode = code;
  });
