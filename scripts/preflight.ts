import "dotenv/config";
import { sql } from "drizzle-orm";

import { ConfigError } from "../src/lib/env";
import { closeDb, getDb } from "../src/db";

/**
 * Validates credentials and connectivity before committing to a long ingest.
 *
 * The catalog build takes 10–15 minutes and burns real API quota, so finding
 * out at minute nine that the TMDB token was the wrong kind is expensive.
 *
 *   npm run preflight
 */

type Status = "ok" | "warn" | "fail";
const results: Array<{ status: Status; label: string; detail: string }> = [];

function record(status: Status, label: string, detail: string) {
  results.push({ status, label, detail });
}

async function checkDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    return record("fail", "DATABASE_URL", "Not set. See .env.example.");
  }

  if (url.startsWith("pglite://")) {
    record(
      "warn",
      "DATABASE_URL",
      "Points at the local PGlite dev database. A real ingest wants a Neon " +
        "connection string — otherwise you'll overwrite your fixture data.",
    );
  }

  try {
    const db = await getDb();
    const rows = await db.execute(sql`
      select count(*)::int as "count"
      from information_schema.tables
      where table_schema = 'public' and table_name = 'titles'
    `);
    const list = (rows.rows ?? rows) as unknown as Array<{ count: number }>;

    if ((list[0]?.count ?? 0) === 0) {
      return record(
        "fail",
        "Database schema",
        "Connected, but no `titles` table. Run: npm run db:migrate",
      );
    }
    record("ok", "Database", "Connected, migrations applied.");
  } catch (err) {
    record("fail", "Database", `Could not connect: ${errText(err)}`);
  }
}

async function checkTmdb() {
  const token = process.env.TMDB_API_TOKEN;
  if (!token) {
    return record("fail", "TMDB_API_TOKEN", "Not set. See .env.example.");
  }

  // The single most common setup mistake: TMDB's settings page shows both a v3
  // "API Key" and a v4 "API Read Access Token", and only the latter works as a
  // bearer token. A v3 key is 32 hex characters; a v4 token is a JWT.
  if (/^[0-9a-f]{32}$/i.test(token)) {
    return record(
      "fail",
      "TMDB_API_TOKEN",
      "That looks like the v3 API Key. This project needs the v4 " +
        '"API Read Access Token" (a long string starting with "eyJ") from ' +
        "https://www.themoviedb.org/settings/api",
    );
  }

  try {
    const res = await fetch(
      "https://api.themoviedb.org/3/watch/providers/movie?watch_region=" +
        (process.env.TMDB_WATCH_REGION ?? "US"),
      { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
    );

    if (res.status === 401) {
      return record("fail", "TMDB", "Token rejected (401).");
    }
    if (!res.ok) {
      return record("fail", "TMDB", `Unexpected ${res.status} response.`);
    }

    const data = (await res.json()) as { results?: unknown[] };
    const count = data.results?.length ?? 0;
    if (count === 0) {
      return record(
        "warn",
        "TMDB",
        `Authenticated, but no providers for region ` +
          `${process.env.TMDB_WATCH_REGION ?? "US"} — check TMDB_WATCH_REGION.`,
      );
    }
    record("ok", "TMDB", `Authenticated. ${count} providers in region.`);
  } catch (err) {
    record("fail", "TMDB", `Request failed: ${errText(err)}`);
  }
}

async function checkOmdb() {
  const key = process.env.OMDB_API_KEY;
  if (!key) {
    return record(
      "warn",
      "OMDB_API_KEY",
      "Not set. The catalog will build fine, but IMDb and Rotten Tomatoes " +
        "scores stay empty and RT sorting won't work.",
    );
  }

  try {
    const url = new URL("https://www.omdbapi.com/");
    url.searchParams.set("apikey", key);
    url.searchParams.set("i", "tt0111161"); // The Shawshank Redemption
    const res = await fetch(url);
    const data = (await res.json()) as { Response: string; Error?: string };

    if (data.Response === "False") {
      const error = data.Error ?? "unknown error";
      if (/limit reached/i.test(error)) {
        return record(
          "warn",
          "OMDb",
          "Key is valid but today's quota is already spent. The backfill " +
            "will resume tomorrow.",
        );
      }
      return record("fail", "OMDb", `Key rejected: ${error}`);
    }
    record("ok", "OMDb", "Authenticated.");
  } catch (err) {
    record("fail", "OMDb", `Request failed: ${errText(err)}`);
  }
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function main() {
  await checkDatabase();
  await Promise.all([checkTmdb(), checkOmdb()]);

  const icon = { ok: "✓", warn: "!", fail: "✗" } as const;
  console.log();
  for (const r of results) {
    console.log(`${icon[r.status]} ${r.label}`);
    console.log(`  ${r.detail}\n`);
  }

  const failed = results.filter((r) => r.status === "fail");
  if (failed.length > 0) {
    console.log(`${failed.length} blocking problem(s). Fix these first.`);
    process.exitCode = 1;
    return;
  }
  console.log("Ready. Next: npm run ingest:catalog -- --limit=50");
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
