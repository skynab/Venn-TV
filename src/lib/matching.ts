import { sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";

import * as schema from "@/db/schema";

/**
 * Any Drizzle Postgres client. Queries take the client as a parameter rather
 * than reaching for a module-level singleton, so tests can run them against an
 * in-process database.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyDb = PgDatabase<any, typeof schema, any>;

export interface MatchRow {
  titleId: number;
  title: string;
  mediaType: "movie" | "tv";
  posterPath: string | null;
  releaseYear: number | null;
  overview: string | null;
  totalRuntimeMinutes: number | null;
  numberOfSeasons: number | null;
  seriesStatus: string | null;
  rtScore: number | null;
  imdbRating: number | null;
  tmdbRating: number | null;
  /** Sum of every participant's score. */
  totalScore: number;
  /** The least enthusiastic participant's score. */
  floorScore: number;
  raterCount: number;
  /** True when every participant flagged it for revisit. */
  mutualRevisit: boolean;
}

export interface MatchOptions {
  /** Boost applied to returning series both people want to revisit. */
  revisitBoost?: number;
  limit?: number;
  onlyActive?: boolean;
}

/**
 * The ranked list of things a group can watch together.
 *
 * Three rules, in order:
 *
 *   1. A frown is an absolute veto. If anyone scored -1, the title is out —
 *      no amount of enthusiasm from the others can rescue it.
 *   2. Only titles everyone has actually rated are eligible. A title one
 *      person loved and the other has not seen yet is not a match, it is a
 *      pending question.
 *   3. Rank by total enthusiasm, then break ties by the *floor*.
 *
 * That last tie-break is the one that matters. `(smile, smile)` and
 * `(excited, neutral)` both total 2, but the first is a genuinely good joint
 * pick and the second is one person dragging the other along. Ordering by the
 * minimum score puts mutual interest on top.
 */
export async function getMatches(
  db: AnyDb,
  sessionId: string,
  options: MatchOptions = {},
): Promise<MatchRow[]> {
  const { revisitBoost = 1, limit = 200, onlyActive = true } = options;

  const rows = await db.execute(sql`
    with session_participants as (
      select id from participants where session_id = ${sessionId}
    ),
    participant_count as (
      select count(*)::int as n from session_participants
    ),
    scored as (
      select
        r.title_id,
        sum(r.score)::int              as total_score,
        min(r.score)::int              as floor_score,
        count(*)::int                  as rater_count,
        bool_and(r.revisit)            as mutual_revisit
      from ratings r
      join session_participants sp on sp.id = r.participant_id
      group by r.title_id
      having
        -- Rule 1: a single frown vetoes the title outright.
        min(r.score) > -1
        -- Rule 2: everyone must have weighed in.
        and count(*) = (select n from participant_count)
    )
    select
      t.id                      as "titleId",
      t.title                   as "title",
      t.media_type              as "mediaType",
      t.poster_path             as "posterPath",
      t.release_year            as "releaseYear",
      t.overview                as "overview",
      t.total_runtime_minutes   as "totalRuntimeMinutes",
      t.number_of_seasons       as "numberOfSeasons",
      t.series_status           as "seriesStatus",
      t.rt_score                as "rtScore",
      t.imdb_rating             as "imdbRating",
      t.tmdb_rating             as "tmdbRating",
      s.total_score             as "totalScore",
      s.floor_score             as "floorScore",
      s.rater_count             as "raterCount",
      s.mutual_revisit          as "mutualRevisit"
    from scored s
    join titles t on t.id = s.title_id
    ${onlyActive ? sql`where t.is_active` : sql``}
    order by
      -- Returning series both people want to pick back up float upward.
      s.total_score
        + case
            when s.mutual_revisit and t.series_status = 'Returning Series'
            then ${revisitBoost}
            else 0
          end desc,
      s.floor_score desc,
      coalesce(t.rt_score, t.imdb_rating * 10, t.tmdb_rating * 10) desc nulls last,
      t.popularity desc nulls last
    limit ${limit}
  `);

  return (rows.rows ?? rows) as unknown as MatchRow[];
}

/**
 * Titles someone else in the session has rated that this participant has not —
 * the "catch up with your friend" deck.
 *
 * Ordered by when the other person rated them, so the second person walks the
 * list in the same order the first person built it.
 */
export async function getCatchUpDeck(
  db: AnyDb,
  sessionId: string,
  participantId: string,
  limit = 100,
): Promise<number[]> {
  const rows = await db.execute(sql`
    select r.title_id as "titleId"
    from ratings r
    join participants p on p.id = r.participant_id
    join titles t on t.id = r.title_id
    where p.session_id = ${sessionId}
      and p.id <> ${participantId}
      and t.is_active
      and not exists (
        select 1 from ratings mine
        where mine.participant_id = ${participantId}
          and mine.title_id = r.title_id
      )
    group by r.title_id
    order by min(r.created_at) asc
    limit ${limit}
  `);

  const result = (rows.rows ?? rows) as unknown as Array<{ titleId: number }>;
  return result.map((r) => r.titleId);
}
