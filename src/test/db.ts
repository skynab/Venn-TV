import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

import * as schema from "@/db/schema";

/**
 * A throwaway Postgres running in-process, with the project's real migrations
 * applied. Tests exercise the actual SQL — including the ranking query and the
 * score check constraint — without needing a database server.
 */
export async function createTestDb() {
  const pglite = new PGlite();
  const db = drizzle(pglite, { schema });

  const migrationsDir = path.join(process.cwd(), "drizzle");
  const files = (await readdir(migrationsDir))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const sqlText = await readFile(path.join(migrationsDir, file), "utf8");
    // drizzle-kit separates statements with this marker.
    for (const statement of sqlText.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) await pglite.exec(trimmed);
    }
  }

  return { db, pglite };
}

/** Minimal title row — only the columns the matching query reads. */
export async function seedTitle(
  pglite: PGlite,
  values: {
    id: number;
    title: string;
    mediaType?: "movie" | "tv";
    rtScore?: number | null;
    imdbRating?: number | null;
    tmdbRating?: number | null;
    popularity?: number | null;
    seriesStatus?: string | null;
    isActive?: boolean;
  },
) {
  const {
    id,
    title,
    mediaType = "movie",
    rtScore = null,
    imdbRating = null,
    tmdbRating = null,
    popularity = 1,
    seriesStatus = null,
    isActive = true,
  } = values;

  await pglite.query(
    `insert into titles
      (id, tmdb_id, media_type, title, rt_score, imdb_rating, tmdb_rating,
       popularity, series_status, is_active)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      id,
      mediaType,
      title,
      rtScore,
      imdbRating,
      tmdbRating,
      popularity,
      seriesStatus,
      isActive,
    ],
  );
}

export async function seedSession(pglite: PGlite, code = "abc123") {
  const res = await pglite.query<{ id: string }>(
    `insert into sessions (code) values ($1) returning id`,
    [code],
  );
  return res.rows[0].id;
}

export async function seedParticipant(
  pglite: PGlite,
  sessionId: string,
  isOwner = false,
) {
  const res = await pglite.query<{ id: string }>(
    `insert into participants (session_id, is_owner) values ($1, $2)
     returning id`,
    [sessionId, isOwner],
  );
  return res.rows[0].id;
}

export async function rate(
  pglite: PGlite,
  participantId: string,
  titleId: number,
  score: number,
  opts: { revisit?: boolean; createdAt?: string } = {},
) {
  const { revisit = false, createdAt } = opts;
  await pglite.query(
    `insert into ratings (participant_id, title_id, score, revisit, created_at)
     values ($1, $2, $3, $4, coalesce($5::timestamptz, now()))`,
    [participantId, titleId, score, revisit, createdAt ?? null],
  );
}
