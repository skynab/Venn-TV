import { and, asc, desc, isNotNull, isNull, lt, or, sql } from "drizzle-orm";

import { getDb } from "@/db";
import { titles } from "@/db/schema";
import { fetchScores, OmdbQuotaExhaustedError } from "@/lib/omdb";

export interface EnrichResult {
  attempted: number;
  updated: number;
  notFound: number;
  quotaExhausted: boolean;
}

/**
 * Phase B: backfill IMDb / Rotten Tomatoes scores from OMDb.
 *
 * OMDb's free tier allows 1,000 requests/day, so this is built to run
 * repeatedly and make partial progress: it walks the most popular unenriched
 * titles first, and stops cleanly the moment the quota is spent.
 */
export async function enrichRatings(opts: {
  max: number;
  staleAfterDays?: number;
  onProgress?: (done: number, total: number) => void;
}): Promise<EnrichResult> {
  const { max, staleAfterDays = 90, onProgress } = opts;
  const db = await getDb();

  const staleBefore = new Date(
    Date.now() - staleAfterDays * 24 * 60 * 60 * 1000,
  );

  const queue = await db
    .select({ id: titles.id, imdbId: titles.imdbId })
    .from(titles)
    .where(
      and(
        isNotNull(titles.imdbId),
        or(
          isNull(titles.ratingsUpdatedAt),
          lt(titles.ratingsUpdatedAt, staleBefore),
        ),
      ),
    )
    // Never-enriched titles first, then the most popular stale ones.
    .orderBy(asc(titles.ratingsUpdatedAt), desc(titles.popularity))
    .limit(max);

  const result: EnrichResult = {
    attempted: 0,
    updated: 0,
    notFound: 0,
    quotaExhausted: false,
  };

  for (const row of queue) {
    if (!row.imdbId) continue;
    result.attempted++;

    let scores;
    try {
      scores = await fetchScores(row.imdbId);
    } catch (err) {
      if (err instanceof OmdbQuotaExhaustedError) {
        result.quotaExhausted = true;
        break;
      }
      throw err;
    }

    if (scores === null) {
      result.notFound++;
      // Stamp it anyway so the queue moves on instead of retrying every run.
      await db
        .update(titles)
        .set({ ratingsUpdatedAt: new Date() })
        .where(sql`${titles.id} = ${row.id}`);
      continue;
    }

    await db
      .update(titles)
      .set({
        imdbRating: scores.imdbRating,
        imdbVotes: scores.imdbVotes,
        rtScore: scores.rtScore,
        metacritic: scores.metacritic,
        ratingsUpdatedAt: new Date(),
      })
      .where(sql`${titles.id} = ${row.id}`);

    result.updated++;
    onProgress?.(result.attempted, queue.length);
  }

  return result;
}
