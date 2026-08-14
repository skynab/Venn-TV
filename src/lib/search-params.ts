import type { BrowseFilters, BrowseSort } from "./browse";

/**
 * Filters live in the URL rather than in component state, so a filtered view is
 * shareable, survives a refresh, and works with the browser's back button.
 */

export const PAGE_SIZE = 24;

const SORTS: BrowseSort[] = [
  "popularity",
  "rt",
  "imdb",
  "tmdb",
  "runtime-asc",
  "runtime-desc",
  "seasons-asc",
  "seasons-desc",
  "newest",
  "oldest",
  "title",
];

export const SORT_LABELS: Record<BrowseSort, string> = {
  popularity: "Most popular",
  rt: "Rotten Tomatoes",
  imdb: "IMDb rating",
  tmdb: "TMDB rating",
  "runtime-asc": "Shortest watch",
  "runtime-desc": "Longest watch",
  "seasons-asc": "Fewest seasons",
  "seasons-desc": "Most seasons",
  newest: "Newest first",
  oldest: "Oldest first",
  title: "A–Z",
};

export type ParamRecord = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function list(value: string | string[] | undefined): string[] {
  const raw = first(value);
  if (!raw) return [];
  return raw
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

function num(value: string | string[] | undefined): number | undefined {
  const raw = first(value);
  if (raw === undefined || raw === "") return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseFilters(params: ParamRecord): BrowseFilters {
  const type = first(params.type);

  return {
    providerGroups: list(params.services),
    genreIds: list(params.genres)
      .map(Number)
      .filter((n) => Number.isFinite(n)),
    mediaType: type === "movie" || type === "tv" ? type : undefined,
    includeRentBuy: first(params.rentbuy) === "1",
    minRt: num(params.minRt),
    minImdb: num(params.minImdb),
    minTmdb: num(params.minTmdb),
    minSeasons: num(params.minSeasons),
    maxSeasons: num(params.maxSeasons),
    maxTotalRuntime: num(params.maxRuntime),
    yearFrom: num(params.from),
    yearTo: num(params.to),
    search: first(params.q),
  };
}

export function parseSort(params: ParamRecord): BrowseSort {
  const raw = first(params.sort) as BrowseSort | undefined;
  return raw && SORTS.includes(raw) ? raw : "popularity";
}

export function parsePage(params: ParamRecord): number {
  const page = num(params.page) ?? 1;
  return page >= 1 ? Math.floor(page) : 1;
}

/** True when anything is narrowing the catalog, so the UI can offer a reset. */
export function hasActiveFilters(filters: BrowseFilters): boolean {
  return Boolean(
    filters.providerGroups?.length ||
      filters.genreIds?.length ||
      filters.mediaType ||
      filters.includeRentBuy ||
      filters.minRt !== undefined ||
      filters.minImdb !== undefined ||
      filters.minTmdb !== undefined ||
      filters.minSeasons !== undefined ||
      filters.maxSeasons !== undefined ||
      filters.maxTotalRuntime !== undefined ||
      filters.yearFrom !== undefined ||
      filters.yearTo !== undefined ||
      filters.search?.trim(),
  );
}

/**
 * Applies changes on top of the current query string. Empty values delete their
 * key so the URL stays readable, and any change resets pagination — otherwise
 * narrowing the filters can strand you on a page that no longer exists.
 */
export function buildQuery(
  current: URLSearchParams,
  changes: Record<string, string | number | string[] | null | undefined>,
): string {
  const next = new URLSearchParams(current.toString());

  for (const [key, value] of Object.entries(changes)) {
    const serialized = Array.isArray(value) ? value.join(",") : value;
    if (
      serialized === null ||
      serialized === undefined ||
      serialized === "" ||
      (Array.isArray(value) && value.length === 0)
    ) {
      next.delete(key);
    } else {
      next.set(key, String(serialized));
    }
  }

  if (!("page" in changes)) next.delete("page");

  const query = next.toString();
  return query ? `?${query}` : "";
}

export function toggleInList(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
}
