import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchScores, OmdbQuotaExhaustedError } from "./omdb";

function mockOmdb(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
}

beforeEach(() => {
  vi.stubEnv("OMDB_API_KEY", "test-key");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("fetchScores", () => {
  it("parses IMDb, Rotten Tomatoes and Metacritic out of Ratings[]", async () => {
    mockOmdb({
      Response: "True",
      imdbRating: "8.8",
      imdbVotes: "2,504,123",
      Metascore: "74",
      Ratings: [
        { Source: "Internet Movie Database", Value: "8.8/10" },
        { Source: "Rotten Tomatoes", Value: "87%" },
        { Source: "Metacritic", Value: "74/100" },
      ],
    });

    const scores = await fetchScores("tt1375666");

    expect(scores).toEqual({
      imdbRating: 8.8,
      // Commas must be stripped or this parses as NaN.
      imdbVotes: 2504123,
      rtScore: 87,
      metacritic: 74,
    });
  });

  it("leaves scores null when a source is absent", async () => {
    mockOmdb({
      Response: "True",
      imdbRating: "6.1",
      imdbVotes: "412",
      Ratings: [{ Source: "Internet Movie Database", Value: "6.1/10" }],
    });

    const scores = await fetchScores("tt0000001");

    expect(scores?.rtScore).toBeNull();
    expect(scores?.metacritic).toBeNull();
    expect(scores?.imdbRating).toBe(6.1);
  });

  it("treats OMDb's 'N/A' as missing rather than zero", async () => {
    mockOmdb({
      Response: "True",
      imdbRating: "N/A",
      imdbVotes: "N/A",
      Ratings: [],
    });

    const scores = await fetchScores("tt0000002");

    expect(scores?.imdbRating).toBeNull();
    expect(scores?.imdbVotes).toBeNull();
  });

  it("returns null for titles OMDb does not know", async () => {
    mockOmdb({ Response: "False", Error: "Movie not found!" });
    expect(await fetchScores("tt9999999")).toBeNull();
  });

  // The enrichment job relies on this to stop cleanly and resume tomorrow
  // instead of hammering a spent quota.
  it("throws a typed error when the daily quota is spent", async () => {
    mockOmdb({ Response: "False", Error: "Request limit reached!" });
    await expect(fetchScores("tt1375666")).rejects.toBeInstanceOf(
      OmdbQuotaExhaustedError,
    );
  });

  it("treats a 401 as quota exhaustion", async () => {
    mockOmdb({ Response: "False", Error: "No API key provided." }, 401);
    await expect(fetchScores("tt1375666")).rejects.toBeInstanceOf(
      OmdbQuotaExhaustedError,
    );
  });
});
