import { tmdbApiToken, watchRegion } from "./env";
import { createThrottle, fetchWithRetry, HttpError } from "./throttle";

const BASE_URL = "https://api.themoviedb.org/3";

/**
 * TMDB's ceiling is documented only as "somewhere in the 40 requests per
 * second range" and can change without notice, so we sit at half of it.
 */
const REQUESTS_PER_SECOND = 20;

const throttle = createThrottle(REQUESTS_PER_SECOND);

export type TmdbMediaType = "movie" | "tv";

async function tmdbGet<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  return throttle(async () => {
    const res = await fetchWithRetry(url.toString(), {
      headers: {
        Authorization: `Bearer ${tmdbApiToken()}`,
        Accept: "application/json",
      },
    });

    if (!res.ok) {
      throw new HttpError(res.status, url.toString(), await res.text());
    }
    return (await res.json()) as T;
  });
}

// ---------------------------------------------------------------------------
// Providers and genres
// ---------------------------------------------------------------------------

export interface TmdbProvider {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
  display_priority: number | null;
}

/**
 * Provider ids are fetched, never hardcoded — services get renamed and re-IDed
 * (HBO Max -> Max being the obvious one) and a stale constant would silently
 * empty out a filter.
 */
export async function fetchProviders(
  mediaType: TmdbMediaType,
  region = watchRegion(),
): Promise<TmdbProvider[]> {
  const data = await tmdbGet<{ results: TmdbProvider[] }>(
    `/watch/providers/${mediaType}`,
    { watch_region: region },
  );
  return data.results ?? [];
}

export interface TmdbGenre {
  id: number;
  name: string;
}

export async function fetchGenres(
  mediaType: TmdbMediaType,
): Promise<TmdbGenre[]> {
  const data = await tmdbGet<{ genres: TmdbGenre[] }>(
    `/genre/${mediaType}/list`,
  );
  return data.genres ?? [];
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

export interface DiscoverResult {
  id: number;
  popularity: number;
}

export interface DiscoverPage {
  page: number;
  total_pages: number;
  total_results: number;
  results: DiscoverResult[];
}

/**
 * One page of "what is included with this subscription", most popular first.
 *
 * `with_watch_monetization_types=flatrate` is essential: without it TMDB also
 * returns titles that are merely rentable on the service, which is not what
 * "I have Netflix" means.
 */
export async function discoverByProvider(opts: {
  mediaType: TmdbMediaType;
  providerIds: number[];
  page: number;
  region?: string;
  minVoteCount?: number;
}): Promise<DiscoverPage> {
  const {
    mediaType,
    providerIds,
    page,
    region = watchRegion(),
    minVoteCount = 50,
  } = opts;

  return tmdbGet<DiscoverPage>(`/discover/${mediaType}`, {
    with_watch_providers: providerIds.join("|"),
    watch_region: region,
    with_watch_monetization_types: "flatrate",
    sort_by: "popularity.desc",
    "vote_count.gte": minVoteCount,
    include_adult: "false",
    page,
  });
}

/** TMDB refuses to paginate past page 500 on discover. */
export const MAX_DISCOVER_PAGE = 500;

// ---------------------------------------------------------------------------
// Title detail
// ---------------------------------------------------------------------------

export interface WatchProviderOffer {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
  display_priority: number | null;
}

export interface RegionWatchProviders {
  link?: string;
  flatrate?: WatchProviderOffer[];
  free?: WatchProviderOffer[];
  ads?: WatchProviderOffer[];
  rent?: WatchProviderOffer[];
  buy?: WatchProviderOffer[];
}

interface CommonDetail {
  id: number;
  overview: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  popularity: number | null;
  vote_average: number | null;
  vote_count: number | null;
  genres: TmdbGenre[];
  "watch/providers"?: { results?: Record<string, RegionWatchProviders> };
  external_ids?: { imdb_id?: string | null };
}

export interface MovieDetail extends CommonDetail {
  title: string;
  original_title: string | null;
  release_date: string | null;
  runtime: number | null;
}

export interface TvDetail extends CommonDetail {
  name: string;
  original_name: string | null;
  first_air_date: string | null;
  number_of_seasons: number | null;
  number_of_episodes: number | null;
  episode_run_time: number[];
  status: string | null;
  seasons: Array<{
    season_number: number;
    episode_count: number | null;
  }>;
}

/**
 * `append_to_response` folds metadata, availability and the IMDb id into a
 * single request instead of three — the difference between ~10k and ~30k calls
 * on a full ingest.
 */
export function fetchMovieDetail(tmdbId: number): Promise<MovieDetail> {
  return tmdbGet<MovieDetail>(`/movie/${tmdbId}`, {
    append_to_response: "watch/providers,external_ids",
  });
}

export function fetchTvDetail(tmdbId: number): Promise<TvDetail> {
  return tmdbGet<TvDetail>(`/tv/${tmdbId}`, {
    append_to_response: "watch/providers,external_ids",
  });
}

/**
 * Availability only — much lighter than a full detail fetch, which is what the
 * nightly refresh wants since availability is the field that actually rots.
 */
export async function fetchTitleWatchProviders(
  mediaType: TmdbMediaType,
  tmdbId: number,
  region = watchRegion(),
): Promise<RegionWatchProviders | null> {
  const data = await tmdbGet<{
    results?: Record<string, RegionWatchProviders>;
  }>(`/${mediaType}/${tmdbId}/watch/providers`);
  return data.results?.[region] ?? null;
}

export interface SeasonDetail {
  season_number: number;
  episodes: Array<{ runtime: number | null }>;
}

export function fetchSeasonDetail(
  tmdbId: number,
  seasonNumber: number,
): Promise<SeasonDetail> {
  return tmdbGet<SeasonDetail>(`/tv/${tmdbId}/season/${seasonNumber}`);
}

// ---------------------------------------------------------------------------
// Derived values
// ---------------------------------------------------------------------------

export function releaseYearOf(date: string | null | undefined): number | null {
  if (!date) return null;
  const year = Number(date.slice(0, 4));
  return Number.isFinite(year) && year > 1800 ? year : null;
}

/**
 * Average episode runtime for a series.
 *
 * `episode_run_time` is empty on a large share of modern TMDB records, so the
 * caller is expected to fall back to `averageRuntimeFromSeason`. Returning
 * null here (rather than 0) is what signals that fallback is needed.
 */
export function averageEpisodeRuntime(detail: TvDetail): number | null {
  const runtimes = (detail.episode_run_time ?? []).filter((r) => r > 0);
  if (runtimes.length === 0) return null;
  return Math.round(runtimes.reduce((a, b) => a + b, 0) / runtimes.length);
}

export function averageRuntimeFromSeason(season: SeasonDetail): number | null {
  const runtimes = (season.episodes ?? [])
    .map((e) => e.runtime)
    .filter((r): r is number => typeof r === "number" && r > 0);
  if (runtimes.length === 0) return null;
  return Math.round(runtimes.reduce((a, b) => a + b, 0) / runtimes.length);
}

/** First season with episodes — series often have a season 0 of specials. */
export function firstRealSeasonNumber(detail: TvDetail): number | null {
  const candidates = (detail.seasons ?? [])
    .filter((s) => s.season_number > 0 && (s.episode_count ?? 0) > 0)
    .sort((a, b) => a.season_number - b.season_number);
  return candidates[0]?.season_number ?? null;
}

export function extractRegionProviders(
  detail: CommonDetail,
  region = watchRegion(),
): RegionWatchProviders | null {
  return detail["watch/providers"]?.results?.[region] ?? null;
}
