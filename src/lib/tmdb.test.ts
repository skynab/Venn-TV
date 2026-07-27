import { describe, expect, it } from "vitest";

import {
  averageEpisodeRuntime,
  averageRuntimeFromSeason,
  firstRealSeasonNumber,
  releaseYearOf,
  type SeasonDetail,
  type TvDetail,
} from "./tmdb";

function tv(partial: Partial<TvDetail>): TvDetail {
  return {
    id: 1,
    name: "Test",
    original_name: "Test",
    overview: null,
    poster_path: null,
    backdrop_path: null,
    popularity: 1,
    vote_average: 7,
    vote_count: 100,
    genres: [],
    first_air_date: "2020-01-01",
    number_of_seasons: 1,
    number_of_episodes: 10,
    episode_run_time: [],
    status: "Ended",
    seasons: [],
    ...partial,
  } as TvDetail;
}

describe("averageEpisodeRuntime", () => {
  it("averages the reported runtimes", () => {
    expect(averageEpisodeRuntime(tv({ episode_run_time: [40, 50] }))).toBe(45);
  });

  // This null is the signal that the season fallback is needed. Returning 0
  // here would silently produce a total watch time of zero for most series.
  it("returns null when TMDB reports no runtimes", () => {
    expect(averageEpisodeRuntime(tv({ episode_run_time: [] }))).toBeNull();
  });

  it("ignores zero-valued runtimes", () => {
    expect(averageEpisodeRuntime(tv({ episode_run_time: [0, 0] }))).toBeNull();
    expect(averageEpisodeRuntime(tv({ episode_run_time: [0, 60] }))).toBe(60);
  });
});

describe("averageRuntimeFromSeason", () => {
  const season = (runtimes: Array<number | null>): SeasonDetail => ({
    season_number: 1,
    episodes: runtimes.map((runtime) => ({ runtime })),
  });

  it("averages non-null episode runtimes", () => {
    expect(averageRuntimeFromSeason(season([28, 30, 32]))).toBe(30);
  });

  it("skips episodes missing a runtime", () => {
    expect(averageRuntimeFromSeason(season([null, 60, null]))).toBe(60);
  });

  it("returns null when the season has no usable runtimes", () => {
    expect(averageRuntimeFromSeason(season([]))).toBeNull();
    expect(averageRuntimeFromSeason(season([null, null]))).toBeNull();
  });
});

describe("firstRealSeasonNumber", () => {
  // Season 0 is the specials bucket; averaging it would misrepresent the show.
  it("skips the specials season", () => {
    const detail = tv({
      seasons: [
        { season_number: 0, episode_count: 5 },
        { season_number: 1, episode_count: 10 },
      ],
    });
    expect(firstRealSeasonNumber(detail)).toBe(1);
  });

  it("skips empty seasons announced before they air", () => {
    const detail = tv({
      seasons: [
        { season_number: 1, episode_count: 0 },
        { season_number: 2, episode_count: 8 },
      ],
    });
    expect(firstRealSeasonNumber(detail)).toBe(2);
  });

  it("returns null when nothing has aired", () => {
    expect(firstRealSeasonNumber(tv({ seasons: [] }))).toBeNull();
  });
});

describe("releaseYearOf", () => {
  it("extracts the year", () => {
    expect(releaseYearOf("1999-03-31")).toBe(1999);
  });

  it("handles missing and malformed dates", () => {
    expect(releaseYearOf(null)).toBeNull();
    expect(releaseYearOf("")).toBeNull();
    expect(releaseYearOf("not-a-date")).toBeNull();
  });
});
