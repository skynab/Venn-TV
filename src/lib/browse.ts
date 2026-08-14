import { and, asc, eq, gte, ilike, lte, sql, type SQL } from "drizzle-orm";

import { genres, titles } from "@/db/schema";
import type { AnyDb } from "./matching";

/**
 * Offer types that mean "included with a subscription you already pay for".
 * `free` and `ads` cover Tubi/Pluto-style services where nothing is owed.
 */
const SUBSCRIPTION_OFFERS = ["flatrate", "free", "ads"] as const;
const PURCHASE_OFFERS = ["rent", "buy"] as const;

export interface BrowseFilters {
  /** Canonical service keys from provider-groups.ts, not raw TMDB ids. */
  providerGroups?: string[];
  /** Widen the service filter to include rent/buy offers. */
  includeRentBuy?: boolean;
  /** Any of these genres (OR), not all of them. */
  genreIds?: number[];
  mediaType?: "movie" | "tv";
  minImdb?: number;
  minRt?: number;
  minTmdb?: number;
  minSeasons?: number;
  maxSeasons?: number;
  /** Total minutes to watch the whole thing. */
  maxTotalRuntime?: number;
  yearFrom?: number;
  yearTo?: number;
  search?: string;
  /** Hide titles this participant has already rated. */
  excludeRatedBy?: string;
  includeInactive?: boolean;
}

export type BrowseSort =
  | "popularity"
  | "rt"
  | "imdb"
  | "tmdb"
  | "runtime-asc"
  | "runtime-desc"
  | "seasons-asc"
  | "seasons-desc"
  | "newest"
  | "oldest"
  | "title";

export interface BrowseTitle {
  id: number;
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  overview: string | null;
  posterPath: string | null;
  releaseYear: number | null;
  rtScore: number | null;
  imdbRating: number | null;
  tmdbRating: number | null;
  totalRuntimeMinutes: number | null;
  numberOfSeasons: number | null;
  seriesStatus: string | null;
}

export interface BrowsePage {
  items: BrowseTitle[];
  total: number;
}

function inList(values: readonly (string | number)[]): SQL {
  return sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  );
}

function buildConditions(filters: BrowseFilters): SQL[] {
  const conditions: SQL[] = [];

  if (!filters.includeInactive) {
    conditions.push(eq(titles.isActive, true));
  }

  if (filters.mediaType) {
    conditions.push(eq(titles.mediaType, filters.mediaType));
  }

  if (filters.providerGroups?.length) {
    const offers = filters.includeRentBuy
      ? [...SUBSCRIPTION_OFFERS, ...PURCHASE_OFFERS]
      : SUBSCRIPTION_OFFERS;

    // EXISTS rather than a join: a title on three of the selected services
    // must not appear three times.
    conditions.push(
      sql`exists (
        select 1
        from title_providers tp
        join providers p on p.id = tp.provider_id
        where tp.title_id = ${titles.id}
          and p.group_key in (${inList(filters.providerGroups)})
          and tp.offer_type in (${inList(offers)})
      )`,
    );
  }

  if (filters.genreIds?.length) {
    conditions.push(
      sql`exists (
        select 1 from title_genres tg
        where tg.title_id = ${titles.id}
          and tg.genre_id in (${inList(filters.genreIds)})
      )`,
    );
  }

  if (filters.excludeRatedBy) {
    conditions.push(
      sql`not exists (
        select 1 from ratings r
        where r.title_id = ${titles.id}
          and r.participant_id = ${filters.excludeRatedBy}
      )`,
    );
  }

  // Score floors deliberately exclude un-enriched titles: during the OMDb
  // backfill most rows have a null rt_score, and treating null as 0 would be
  // just as wrong as treating it as 100.
  if (filters.minImdb !== undefined) {
    conditions.push(gte(titles.imdbRating, filters.minImdb));
  }
  if (filters.minRt !== undefined) {
    conditions.push(gte(titles.rtScore, filters.minRt));
  }
  if (filters.minTmdb !== undefined) {
    conditions.push(gte(titles.tmdbRating, filters.minTmdb));
  }

  if (filters.minSeasons !== undefined) {
    conditions.push(gte(titles.numberOfSeasons, filters.minSeasons));
  }
  if (filters.maxSeasons !== undefined) {
    conditions.push(lte(titles.numberOfSeasons, filters.maxSeasons));
  }
  if (filters.maxTotalRuntime !== undefined) {
    conditions.push(lte(titles.totalRuntimeMinutes, filters.maxTotalRuntime));
  }

  if (filters.yearFrom !== undefined) {
    conditions.push(gte(titles.releaseYear, filters.yearFrom));
  }
  if (filters.yearTo !== undefined) {
    conditions.push(lte(titles.releaseYear, filters.yearTo));
  }

  if (filters.search?.trim()) {
    conditions.push(ilike(titles.title, `%${filters.search.trim()}%`));
  }

  return conditions;
}

/**
 * `nulls last` on every descending sort. Without it Postgres sorts nulls first
 * on DESC, which would put every un-enriched title at the top of "best rated".
 */
function orderFor(sort: BrowseSort): SQL[] {
  switch (sort) {
    case "rt":
      return [sql`${titles.rtScore} desc nulls last`];
    case "imdb":
      return [sql`${titles.imdbRating} desc nulls last`];
    case "tmdb":
      return [sql`${titles.tmdbRating} desc nulls last`];
    case "runtime-asc":
      return [sql`${titles.totalRuntimeMinutes} asc nulls last`];
    case "runtime-desc":
      return [sql`${titles.totalRuntimeMinutes} desc nulls last`];
    case "seasons-asc":
      return [sql`${titles.numberOfSeasons} asc nulls last`];
    case "seasons-desc":
      return [sql`${titles.numberOfSeasons} desc nulls last`];
    case "newest":
      return [sql`${titles.releaseYear} desc nulls last`];
    case "oldest":
      return [sql`${titles.releaseYear} asc nulls last`];
    case "title":
      return [asc(titles.title)];
    case "popularity":
    default:
      return [sql`${titles.popularity} desc nulls last`];
  }
}

export async function browseTitles(
  db: AnyDb,
  opts: {
    filters?: BrowseFilters;
    sort?: BrowseSort;
    limit?: number;
    offset?: number;
  } = {},
): Promise<BrowsePage> {
  const { filters = {}, sort = "popularity", limit = 60, offset = 0 } = opts;

  const conditions = buildConditions(filters);
  const where = conditions.length ? and(...conditions) : undefined;

  // The page and its total are independent. Awaiting them in sequence costs
  // two full round trips on Neon's HTTP driver, where every query is its own
  // request — so they go out together.
  const itemsQuery = db
    .select({
      id: titles.id,
      tmdbId: titles.tmdbId,
      mediaType: titles.mediaType,
      title: titles.title,
      overview: titles.overview,
      posterPath: titles.posterPath,
      releaseYear: titles.releaseYear,
      rtScore: titles.rtScore,
      imdbRating: titles.imdbRating,
      tmdbRating: titles.tmdbRating,
      totalRuntimeMinutes: titles.totalRuntimeMinutes,
      numberOfSeasons: titles.numberOfSeasons,
      seriesStatus: titles.seriesStatus,
    })
    .from(titles)
    .where(where)
    // `titles.id` as a final key keeps pagination stable when the sort column
    // ties — otherwise rows can repeat or vanish across pages.
    .orderBy(...orderFor(sort), asc(titles.id))
    .limit(limit)
    .offset(offset);

  const countQuery = db
    .select({ total: sql<number>`count(*)::int` })
    .from(titles)
    .where(where);

  const [items, counted] = await Promise.all([itemsQuery, countQuery]);

  return {
    items: items as BrowseTitle[],
    total: counted[0]?.total ?? 0,
  };
}

/**
 * Fetches specific titles, preserving the order of `titleIds` — the catch-up
 * deck is ordered by when the other person rated each one, and a plain
 * `where in (...)` would discard that.
 */
export async function getTitlesByIds(
  db: AnyDb,
  titleIds: number[],
): Promise<BrowseTitle[]> {
  if (titleIds.length === 0) return [];

  const rows = await db
    .select({
      id: titles.id,
      tmdbId: titles.tmdbId,
      mediaType: titles.mediaType,
      title: titles.title,
      overview: titles.overview,
      posterPath: titles.posterPath,
      releaseYear: titles.releaseYear,
      rtScore: titles.rtScore,
      imdbRating: titles.imdbRating,
      tmdbRating: titles.tmdbRating,
      totalRuntimeMinutes: titles.totalRuntimeMinutes,
      numberOfSeasons: titles.numberOfSeasons,
      seriesStatus: titles.seriesStatus,
    })
    .from(titles)
    .where(sql`${titles.id} in (${inList(titleIds)})`);

  const byId = new Map((rows as BrowseTitle[]).map((r) => [r.id, r]));
  return titleIds
    .map((id) => byId.get(id))
    .filter((t): t is BrowseTitle => t !== undefined);
}

export interface TitleServices {
  titleId: number;
  groupKey: string;
  offerType: string;
}

/**
 * Which services carry each of the given titles. Fetched separately so the
 * main browse query stays one row per title.
 */
export async function getServicesForTitles(
  db: AnyDb,
  titleIds: number[],
): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  if (titleIds.length === 0) return result;

  const rows = await db.execute(sql`
    select distinct tp.title_id as "titleId", p.group_key as "groupKey"
    from title_providers tp
    join providers p on p.id = tp.provider_id
    where tp.title_id in (${inList(titleIds)})
      and tp.offer_type in (${inList(SUBSCRIPTION_OFFERS)})
    order by p.group_key
  `);

  const list = (rows.rows ?? rows) as unknown as Array<{
    titleId: number;
    groupKey: string;
  }>;

  for (const row of list) {
    result.set(row.titleId, [...(result.get(row.titleId) ?? []), row.groupKey]);
  }
  return result;
}

/** Services and genres that actually have titles, for the filter panel. */
export async function getFilterOptions(db: AnyDb) {
  const serviceRows = await db.execute(sql`
    select p.group_key as "groupKey", count(distinct tp.title_id)::int as "count"
    from providers p
    join title_providers tp on tp.provider_id = p.id
    join titles t on t.id = tp.title_id
    where p.is_tracked and t.is_active
      and tp.offer_type in (${inList(SUBSCRIPTION_OFFERS)})
    group by p.group_key
    order by count(distinct tp.title_id) desc
  `);

  const genreRows = await db
    .select({ id: genres.id, name: genres.name })
    .from(genres)
    .orderBy(asc(genres.name));

  return {
    services: ((serviceRows.rows ?? serviceRows) as unknown as Array<{
      groupKey: string;
      count: number;
    }>),
    genres: genreRows,
  };
}
