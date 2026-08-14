import { and, eq, inArray, sql } from "drizzle-orm";

import { getDb } from "@/db";
import {
  genres,
  providers,
  titleGenres,
  titleProviders,
  titles,
  type NewTitle,
} from "@/db/schema";
import { watchRegion } from "@/lib/env";
import { groupKeyForProvider, isTrackedGroup } from "@/lib/provider-groups";
import {
  averageEpisodeRuntime,
  averageRuntimeFromSeason,
  discoverByProvider,
  extractRegionProviders,
  fetchGenres,
  fetchMovieDetail,
  fetchProviders,
  fetchSeasonDetail,
  fetchTvDetail,
  firstRealSeasonNumber,
  MAX_DISCOVER_PAGE,
  releaseYearOf,
  type RegionWatchProviders,
  type TmdbMediaType,
} from "@/lib/tmdb";

export interface TitleRef {
  tmdbId: number;
  mediaType: TmdbMediaType;
}

const OFFER_TYPES = ["flatrate", "free", "ads", "rent", "buy"] as const;
type OfferType = (typeof OFFER_TYPES)[number];

interface Offer {
  providerId: number;
  providerName: string;
  logoPath: string | null;
  displayPriority: number | null;
  offerType: OfferType;
}

// ---------------------------------------------------------------------------
// Reference data
// ---------------------------------------------------------------------------

/**
 * Syncs the provider list for both media types, assigning each a canonical
 * group key. Ids come from TMDB every run rather than from a constant, so a
 * service rename cannot quietly empty out a filter.
 */
export async function syncProviders(region = watchRegion()) {
  const db = await getDb();
  const [movieProviders, tvProviders] = await Promise.all([
    fetchProviders("movie", region),
    fetchProviders("tv", region),
  ]);

  const byId = new Map<number, (typeof movieProviders)[number]>();
  for (const p of [...movieProviders, ...tvProviders]) {
    byId.set(p.provider_id, p);
  }

  const rows = [...byId.values()].map((p) => {
    const groupKey = groupKeyForProvider(p.provider_name);
    return {
      id: p.provider_id,
      name: p.provider_name,
      logoPath: p.logo_path,
      displayPriority: p.display_priority,
      groupKey,
      isTracked: isTrackedGroup(groupKey),
    };
  });

  for (const batch of chunk(rows, 200)) {
    await db
      .insert(providers)
      .values(batch)
      .onConflictDoUpdate({
        target: providers.id,
        set: {
          name: sql`excluded.name`,
          logoPath: sql`excluded.logo_path`,
          displayPriority: sql`excluded.display_priority`,
          groupKey: sql`excluded.group_key`,
          isTracked: sql`excluded.is_tracked`,
        },
      });
  }

  return rows.length;
}

export async function syncGenres() {
  const db = await getDb();
  const [movieGenres, tvGenres] = await Promise.all([
    fetchGenres("movie"),
    fetchGenres("tv"),
  ]);

  const byId = new Map<number, string>();
  for (const g of [...movieGenres, ...tvGenres]) byId.set(g.id, g.name);

  const rows = [...byId.entries()].map(([id, name]) => ({ id, name }));
  if (rows.length === 0) return 0;

  await db
    .insert(genres)
    .values(rows)
    .onConflictDoUpdate({
      target: genres.id,
      set: { name: sql`excluded.name` },
    });

  return rows.length;
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

/**
 * Walks `/discover` for every tracked service and returns the deduplicated set
 * of titles to ingest. All provider ids in a group are queried together via
 * TMDB's `|` (OR) syntax, so one request covers "Netflix and its ad tier".
 */
export async function collectTargetTitles(opts: {
  pagesPerService: number;
  region?: string;
  minVoteCount?: number;
  onProgress?: (message: string) => void;
}): Promise<TitleRef[]> {
  const {
    pagesPerService,
    region = watchRegion(),
    minVoteCount = 50,
    onProgress,
  } = opts;

  const db = await getDb();
  const tracked = await db
    .select({ id: providers.id, groupKey: providers.groupKey })
    .from(providers)
    .where(eq(providers.isTracked, true));

  const groups = new Map<string, number[]>();
  for (const p of tracked) {
    groups.set(p.groupKey, [...(groups.get(p.groupKey) ?? []), p.id]);
  }

  const seen = new Set<string>();
  const results: TitleRef[] = [];

  for (const [groupKey, providerIds] of groups) {
    for (const mediaType of ["movie", "tv"] as const) {
      let discovered = 0;

      for (let page = 1; page <= pagesPerService; page++) {
        if (page > MAX_DISCOVER_PAGE) break;

        const data = await discoverByProvider({
          mediaType,
          providerIds,
          page,
          region,
          minVoteCount,
        });

        for (const result of data.results) {
          const key = `${mediaType}:${result.id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          results.push({ tmdbId: result.id, mediaType });
          discovered++;
        }

        if (page >= data.total_pages) break;
      }

      onProgress?.(
        `  ${groupKey} ${mediaType}: +${discovered} new (${results.length} total)`,
      );
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Title detail
// ---------------------------------------------------------------------------

interface ResolvedTitle {
  row: NewTitle;
  genreIds: number[];
  offers: Offer[];
}

async function resolveMovie(tmdbId: number): Promise<ResolvedTitle> {
  const detail = await fetchMovieDetail(tmdbId);
  const runtime = detail.runtime && detail.runtime > 0 ? detail.runtime : null;

  return {
    row: {
      tmdbId: detail.id,
      mediaType: "movie",
      imdbId: detail.external_ids?.imdb_id || null,
      title: detail.title,
      originalTitle: detail.original_title,
      overview: detail.overview,
      posterPath: detail.poster_path,
      backdropPath: detail.backdrop_path,
      releaseYear: releaseYearOf(detail.release_date),
      tmdbRating: detail.vote_average,
      tmdbVoteCount: detail.vote_count,
      runtimeMinutes: runtime,
      totalRuntimeMinutes: runtime,
      popularity: detail.popularity,
      isActive: true,
      metadataUpdatedAt: new Date(),
      providersUpdatedAt: new Date(),
    },
    genreIds: detail.genres?.map((g) => g.id) ?? [],
    offers: offersFrom(extractRegionProviders(detail)),
  };
}

async function resolveTv(tmdbId: number): Promise<ResolvedTitle> {
  const detail = await fetchTvDetail(tmdbId);

  // `episode_run_time` is empty on a large share of modern TMDB records, so
  // fall back to averaging the first real season's episode runtimes. Without
  // this the "total watch time" sort is null for most series.
  let avgRuntime = averageEpisodeRuntime(detail);
  if (avgRuntime === null) {
    const seasonNumber = firstRealSeasonNumber(detail);
    if (seasonNumber !== null) {
      try {
        const season = await fetchSeasonDetail(detail.id, seasonNumber);
        avgRuntime = averageRuntimeFromSeason(season);
      } catch {
        avgRuntime = null;
      }
    }
  }

  const episodes = detail.number_of_episodes ?? null;
  const totalRuntime =
    avgRuntime !== null && episodes !== null && episodes > 0
      ? avgRuntime * episodes
      : null;

  return {
    row: {
      tmdbId: detail.id,
      mediaType: "tv",
      imdbId: detail.external_ids?.imdb_id || null,
      title: detail.name,
      originalTitle: detail.original_name,
      overview: detail.overview,
      posterPath: detail.poster_path,
      backdropPath: detail.backdrop_path,
      releaseYear: releaseYearOf(detail.first_air_date),
      tmdbRating: detail.vote_average,
      tmdbVoteCount: detail.vote_count,
      numberOfSeasons: detail.number_of_seasons,
      numberOfEpisodes: episodes,
      avgEpisodeRuntime: avgRuntime,
      totalRuntimeMinutes: totalRuntime,
      seriesStatus: detail.status,
      popularity: detail.popularity,
      isActive: true,
      metadataUpdatedAt: new Date(),
      providersUpdatedAt: new Date(),
    },
    genreIds: detail.genres?.map((g) => g.id) ?? [],
    offers: offersFrom(extractRegionProviders(detail)),
  };
}

function offersFrom(regionProviders: RegionWatchProviders | null): Offer[] {
  if (!regionProviders) return [];

  const offers: Offer[] = [];
  const seen = new Set<string>();

  for (const offerType of OFFER_TYPES) {
    for (const entry of regionProviders[offerType] ?? []) {
      const key = `${entry.provider_id}:${offerType}`;
      if (seen.has(key)) continue;
      seen.add(key);
      offers.push({
        providerId: entry.provider_id,
        providerName: entry.provider_name,
        logoPath: entry.logo_path,
        displayPriority: entry.display_priority,
        offerType,
      });
    }
  }
  return offers;
}

export function resolveTitle(ref: TitleRef): Promise<ResolvedTitle> {
  return ref.mediaType === "movie"
    ? resolveMovie(ref.tmdbId)
    : resolveTv(ref.tmdbId);
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

/**
 * Upserts a batch of titles and fully replaces their genre and provider links.
 *
 * Availability is replaced rather than merged: a title leaving Netflix shows up
 * as an absent row, never as a tombstone, so a merge would keep stale services
 * forever.
 */
export async function persistTitles(resolved: ResolvedTitle[]) {
  if (resolved.length === 0) return;
  const db = await getDb();

  const inserted = await db
    .insert(titles)
    .values(resolved.map((r) => r.row))
    .onConflictDoUpdate({
      target: [titles.tmdbId, titles.mediaType],
      set: {
        imdbId: sql`excluded.imdb_id`,
        title: sql`excluded.title`,
        originalTitle: sql`excluded.original_title`,
        overview: sql`excluded.overview`,
        posterPath: sql`excluded.poster_path`,
        backdropPath: sql`excluded.backdrop_path`,
        releaseYear: sql`excluded.release_year`,
        tmdbRating: sql`excluded.tmdb_rating`,
        tmdbVoteCount: sql`excluded.tmdb_vote_count`,
        runtimeMinutes: sql`excluded.runtime_minutes`,
        numberOfSeasons: sql`excluded.number_of_seasons`,
        numberOfEpisodes: sql`excluded.number_of_episodes`,
        avgEpisodeRuntime: sql`excluded.avg_episode_runtime`,
        totalRuntimeMinutes: sql`excluded.total_runtime_minutes`,
        seriesStatus: sql`excluded.series_status`,
        popularity: sql`excluded.popularity`,
        isActive: sql`excluded.is_active`,
        metadataUpdatedAt: sql`excluded.metadata_updated_at`,
        providersUpdatedAt: sql`excluded.providers_updated_at`,
      },
    })
    .returning({
      id: titles.id,
      tmdbId: titles.tmdbId,
      mediaType: titles.mediaType,
    });

  const idByKey = new Map(
    inserted.map((row) => [`${row.mediaType}:${row.tmdbId}`, row.id]),
  );

  const titleIds = [...idByKey.values()];

  const genreRows = resolved.flatMap((r) => {
    const titleId = idByKey.get(`${r.row.mediaType}:${r.row.tmdbId}`);
    if (!titleId) return [];
    return r.genreIds.map((genreId) => ({ titleId, genreId }));
  });

  const providerRows = resolved.flatMap((r) => {
    const titleId = idByKey.get(`${r.row.mediaType}:${r.row.tmdbId}`);
    if (!titleId) return [];
    return r.offers.map((o) => ({
      titleId,
      providerId: o.providerId,
      region: watchRegion(),
      offerType: o.offerType,
    }));
  });

  // A title's `watch/providers` block can name a provider that is absent from
  // the `/watch/providers/{type}` directory. Inserting the link first would
  // violate the foreign key and abort the batch, so register any stragglers
  // from the offer payload itself, which already carries their name and logo.
  await ensureProvidersExist(resolved.flatMap((r) => r.offers));

  await db.delete(titleGenres).where(inArray(titleGenres.titleId, titleIds));
  await db
    .delete(titleProviders)
    .where(
      and(
        inArray(titleProviders.titleId, titleIds),
        eq(titleProviders.region, watchRegion()),
      ),
    );

  for (const batch of chunk(genreRows, 500)) {
    await db.insert(titleGenres).values(batch).onConflictDoNothing();
  }
  for (const batch of chunk(providerRows, 500)) {
    await db.insert(titleProviders).values(batch).onConflictDoNothing();
  }
}

/**
 * Registers any provider seen on a title but missing from the directory sync.
 * Existing rows are left alone — `syncProviders` is the authority for those.
 */
async function ensureProvidersExist(offers: Offer[]) {
  if (offers.length === 0) return;
  const db = await getDb();

  const byId = new Map<number, Offer>();
  for (const offer of offers) byId.set(offer.providerId, offer);

  const rows = [...byId.values()].map((offer) => {
    const groupKey = groupKeyForProvider(offer.providerName);
    return {
      id: offer.providerId,
      name: offer.providerName,
      logoPath: offer.logoPath,
      displayPriority: offer.displayPriority,
      groupKey,
      isTracked: isTrackedGroup(groupKey),
    };
  });

  for (const batch of chunk(rows, 200)) {
    await db.insert(providers).values(batch).onConflictDoNothing();
  }
}

// ---------------------------------------------------------------------------

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}
