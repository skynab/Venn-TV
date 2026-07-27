import { omdbApiKey } from "./env";
import { createThrottle, fetchWithRetry } from "./throttle";

const BASE_URL = "https://www.omdbapi.com/";

const throttle = createThrottle(10);

interface OmdbRating {
  Source: string;
  Value: string;
}

interface OmdbResponse {
  Response: "True" | "False";
  Error?: string;
  imdbRating?: string;
  imdbVotes?: string;
  Metascore?: string;
  Ratings?: OmdbRating[];
}

export interface TitleScores {
  imdbRating: number | null;
  imdbVotes: number | null;
  rtScore: number | null;
  metacritic: number | null;
}

/**
 * Thrown when OMDb reports the daily request allowance is spent. The free tier
 * is 1,000 requests/day, which is the tightest limit in the project — the
 * enrichment job catches this and stops cleanly so it can resume tomorrow
 * rather than burning through retries.
 */
export class OmdbQuotaExhaustedError extends Error {
  constructor() {
    super("OMDb daily request limit reached");
    this.name = "OmdbQuotaExhaustedError";
  }
}

const EMPTY_SCORES: TitleScores = {
  imdbRating: null,
  imdbVotes: null,
  rtScore: null,
  metacritic: null,
};

/**
 * Fetches IMDb / Rotten Tomatoes / Metacritic scores for one IMDb id.
 *
 * Returns null when OMDb has no record of the title — a normal outcome for
 * obscure entries, and distinct from an error.
 */
export async function fetchScores(imdbId: string): Promise<TitleScores | null> {
  const url = new URL(BASE_URL);
  url.searchParams.set("apikey", omdbApiKey());
  url.searchParams.set("i", imdbId);
  url.searchParams.set("tomatoes", "true");

  const data = await throttle(async () => {
    const res = await fetchWithRetry(url.toString(), {
      headers: { Accept: "application/json" },
    });
    if (res.status === 401) {
      throw new OmdbQuotaExhaustedError();
    }
    return (await res.json()) as OmdbResponse;
  });

  if (data.Response === "False") {
    const error = data.Error ?? "";
    if (/limit reached/i.test(error)) {
      throw new OmdbQuotaExhaustedError();
    }
    // "Incorrect IMDb ID" / "Movie not found!" — nothing to record.
    return null;
  }

  return {
    ...EMPTY_SCORES,
    imdbRating: parseNumber(data.imdbRating),
    imdbVotes: parseNumber(data.imdbVotes?.replace(/,/g, "")),
    rtScore: findRating(data.Ratings, "Rotten Tomatoes", parsePercent),
    metacritic:
      findRating(data.Ratings, "Metacritic", parseOutOf100) ??
      parseNumber(data.Metascore),
  };
}

function findRating(
  ratings: OmdbRating[] | undefined,
  source: string,
  parse: (value: string) => number | null,
): number | null {
  const match = ratings?.find((r) => r.Source === source);
  return match ? parse(match.Value) : null;
}

/** "94%" -> 94 */
function parsePercent(value: string): number | null {
  const parsed = Number(value.replace("%", "").trim());
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

/** "81/100" -> 81 */
function parseOutOf100(value: string): number | null {
  const parsed = Number(value.split("/")[0]?.trim());
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

function parseNumber(value: string | undefined): number | null {
  if (!value || value === "N/A") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
