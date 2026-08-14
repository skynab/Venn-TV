import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";

import { RATING_SMILE } from "@/db/schema";
import {
  createTestDb,
  rate,
  seedParticipant,
  seedSession,
  seedTitle,
} from "@/test/db";
import {
  browseTitles,
  getFilterOptions,
  getServicesForTitles,
} from "./browse";
import type { AnyDb } from "./matching";

let db: AnyDb;
let pg: PGlite;

beforeEach(async () => {
  const created = await createTestDb();
  db = created.db as unknown as AnyDb;
  pg = created.pglite;
});

async function seedProvider(
  id: number,
  name: string,
  groupKey: string,
  isTracked = true,
) {
  await pg.query(
    `insert into providers (id, name, group_key, is_tracked)
     values ($1, $2, $3, $4)`,
    [id, name, groupKey, isTracked],
  );
}

async function link(titleId: number, providerId: number, offerType: string) {
  await pg.query(
    `insert into title_providers (title_id, provider_id, region, offer_type)
     values ($1, $2, 'US', $3)`,
    [titleId, providerId, offerType],
  );
}

async function seedGenre(id: number, name: string) {
  await pg.query(`insert into genres (id, name) values ($1, $2)`, [id, name]);
}

async function tagGenre(titleId: number, genreId: number) {
  await pg.query(
    `insert into title_genres (title_id, genre_id) values ($1, $2)`,
    [titleId, genreId],
  );
}

const names = (page: { items: Array<{ title: string }> }) =>
  page.items.map((i) => i.title);

describe("service filter", () => {
  beforeEach(async () => {
    // Two TMDB ids that are one real subscription — the alias case.
    await seedProvider(8, "Netflix", "netflix");
    await seedProvider(1796, "Netflix basic with Ads", "netflix");
    await seedProvider(15, "Hulu", "hulu");

    await seedTitle(pg, { id: 1, title: "On Netflix" });
    await seedTitle(pg, { id: 2, title: "On Hulu" });
    await seedTitle(pg, { id: 3, title: "On Netflix Ads Tier" });

    await link(1, 8, "flatrate");
    await link(2, 15, "flatrate");
    await link(3, 1796, "flatrate");
  });

  it("matches on canonical service, across TMDB's alias ids", async () => {
    const page = await browseTitles(db, {
      filters: { providerGroups: ["netflix"] },
      sort: "title",
    });
    expect(names(page)).toEqual(["On Netflix", "On Netflix Ads Tier"]);
  });

  it("returns a title once even when several selected services carry it", async () => {
    await link(1, 15, "flatrate");
    const page = await browseTitles(db, {
      filters: { providerGroups: ["netflix", "hulu"] },
      sort: "title",
    });
    expect(names(page).filter((n) => n === "On Netflix")).toHaveLength(1);
    expect(page.total).toBe(3);
  });

  // The distinction that keeps "what can we watch tonight" honest.
  it("excludes rent/buy offers unless asked for", async () => {
    await seedProvider(10, "Amazon Video", "amazon-video", false);
    await seedTitle(pg, { id: 4, title: "Rental Only" });
    await link(4, 10, "rent");

    const withoutRentals = await browseTitles(db, {
      filters: { providerGroups: ["amazon-video"] },
    });
    expect(withoutRentals.total).toBe(0);

    const withRentals = await browseTitles(db, {
      filters: { providerGroups: ["amazon-video"], includeRentBuy: true },
    });
    expect(names(withRentals)).toEqual(["Rental Only"]);
  });

  it("counts free and ad-supported tiers as watchable", async () => {
    await seedProvider(73, "Tubi", "tubi");
    await seedTitle(pg, { id: 5, title: "Free With Ads" });
    await link(5, 73, "ads");

    const page = await browseTitles(db, {
      filters: { providerGroups: ["tubi"] },
    });
    expect(names(page)).toEqual(["Free With Ads"]);
  });
});

describe("genre filter", () => {
  beforeEach(async () => {
    await seedGenre(28, "Action");
    await seedGenre(35, "Comedy");
    await seedGenre(18, "Drama");

    await seedTitle(pg, { id: 1, title: "Action Movie" });
    await seedTitle(pg, { id: 2, title: "Comedy Movie" });
    await seedTitle(pg, { id: 3, title: "Action Comedy" });

    await tagGenre(1, 28);
    await tagGenre(2, 35);
    await tagGenre(3, 28);
    await tagGenre(3, 35);
  });

  it("matches any selected genre, not all of them", async () => {
    const page = await browseTitles(db, {
      filters: { genreIds: [28, 35] },
      sort: "title",
    });
    expect(names(page)).toEqual(["Action Comedy", "Action Movie", "Comedy Movie"]);
  });

  it("returns multi-genre titles once", async () => {
    const page = await browseTitles(db, { filters: { genreIds: [28, 35] } });
    expect(page.total).toBe(3);
  });

  it("filters to a single genre", async () => {
    const page = await browseTitles(db, {
      filters: { genreIds: [18] },
    });
    expect(page.total).toBe(0);
  });
});

describe("score and length filters", () => {
  beforeEach(async () => {
    await seedTitle(pg, { id: 1, title: "Great", rtScore: 95, imdbRating: 8.5 });
    await seedTitle(pg, { id: 2, title: "Poor", rtScore: 20, imdbRating: 4.0 });
    await seedTitle(pg, { id: 3, title: "Unenriched" });
  });

  // During the OMDb backfill most rows have no score. Treating null as 0 or as
  // 100 would both be wrong, so a score floor excludes them outright.
  it("excludes un-enriched titles when a score floor is set", async () => {
    const page = await browseTitles(db, { filters: { minRt: 50 } });
    expect(names(page)).toEqual(["Great"]);
  });

  it("includes un-enriched titles when no floor is set", async () => {
    const page = await browseTitles(db, {});
    expect(page.total).toBe(3);
  });

  it("filters by total watch time", async () => {
    await pg.query(`update titles set total_runtime_minutes = 90 where id = 1`);
    await pg.query(`update titles set total_runtime_minutes = 3000 where id = 2`);

    const page = await browseTitles(db, {
      filters: { maxTotalRuntime: 120 },
    });
    expect(names(page)).toEqual(["Great"]);
  });

  it("filters by season count range", async () => {
    await pg.query(
      `update titles set media_type = 'tv', number_of_seasons = 2 where id = 1`,
    );
    await pg.query(
      `update titles set media_type = 'tv', number_of_seasons = 9 where id = 2`,
    );

    const page = await browseTitles(db, {
      filters: { minSeasons: 1, maxSeasons: 3 },
    });
    expect(names(page)).toEqual(["Great"]);
  });

  it("filters by release year range", async () => {
    await pg.query(`update titles set release_year = 1995 where id = 1`);
    await pg.query(`update titles set release_year = 2024 where id = 2`);

    const page = await browseTitles(db, {
      filters: { yearFrom: 2000 },
    });
    expect(names(page)).toEqual(["Poor"]);
  });

  it("searches titles case-insensitively", async () => {
    const page = await browseTitles(db, { filters: { search: "grea" } });
    expect(names(page)).toEqual(["Great"]);
  });
});

describe("sorting", () => {
  beforeEach(async () => {
    await seedTitle(pg, {
      id: 1,
      title: "Bravo",
      rtScore: 50,
      popularity: 10,
    });
    await seedTitle(pg, {
      id: 2,
      title: "Alpha",
      rtScore: 90,
      popularity: 5,
    });
    await seedTitle(pg, { id: 3, title: "Charlie", popularity: 1 });
  });

  // Nulls sort first on DESC in Postgres, which would put every un-enriched
  // title at the top of "best rated".
  it("keeps un-scored titles last when sorting by score", async () => {
    const page = await browseTitles(db, { sort: "rt" });
    expect(names(page)).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("sorts by popularity by default", async () => {
    const page = await browseTitles(db, {});
    expect(names(page)).toEqual(["Bravo", "Alpha", "Charlie"]);
  });

  it("sorts alphabetically", async () => {
    const page = await browseTitles(db, { sort: "title" });
    expect(names(page)).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("paginates without repeating or dropping tied rows", async () => {
    // All three tie on rt_score, so only the id tiebreak keeps paging stable.
    await pg.query(`update titles set rt_score = 70`);

    const first = await browseTitles(db, { sort: "rt", limit: 2, offset: 0 });
    const second = await browseTitles(db, { sort: "rt", limit: 2, offset: 2 });

    expect(first.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    const all = [...names(first), ...names(second)];
    expect(new Set(all).size).toBe(3);
    expect(first.total).toBe(3);
  });
});

describe("excludeRatedBy", () => {
  it("hides what this participant already rated, but not the other person's", async () => {
    const sessionId = await seedSession(pg);
    const alice = await seedParticipant(pg, sessionId, true);
    const bob = await seedParticipant(pg, sessionId);

    await seedTitle(pg, { id: 1, title: "Alice Rated" });
    await seedTitle(pg, { id: 2, title: "Bob Rated" });
    await seedTitle(pg, { id: 3, title: "Nobody Rated" });

    await rate(pg, alice, 1, RATING_SMILE);
    await rate(pg, bob, 2, RATING_SMILE);

    const page = await browseTitles(db, {
      filters: { excludeRatedBy: alice },
      sort: "title",
    });
    expect(names(page)).toEqual(["Bob Rated", "Nobody Rated"]);
  });
});

describe("inactive titles", () => {
  it("are hidden by default and shown on request", async () => {
    await seedTitle(pg, { id: 1, title: "Live" });
    await seedTitle(pg, { id: 2, title: "Gone", isActive: false });

    expect(names(await browseTitles(db, {}))).toEqual(["Live"]);
    expect(
      (await browseTitles(db, { filters: { includeInactive: true } })).total,
    ).toBe(2);
  });
});

describe("getServicesForTitles", () => {
  it("groups services by title and dedupes aliases", async () => {
    await seedProvider(8, "Netflix", "netflix");
    await seedProvider(1796, "Netflix basic with Ads", "netflix");
    await seedProvider(15, "Hulu", "hulu");

    await seedTitle(pg, { id: 1, title: "Both" });
    await link(1, 8, "flatrate");
    await link(1, 1796, "flatrate");
    await link(1, 15, "flatrate");

    const map = await getServicesForTitles(db, [1]);
    expect(map.get(1)).toEqual(["hulu", "netflix"]);
  });

  it("omits rent/buy-only services", async () => {
    await seedProvider(10, "Amazon Video", "amazon-video", false);
    await seedTitle(pg, { id: 1, title: "Rental" });
    await link(1, 10, "buy");

    expect(await getServicesForTitles(db, [1])).toEqual(new Map());
  });

  it("handles an empty input without querying", async () => {
    expect(await getServicesForTitles(db, [])).toEqual(new Map());
  });
});

describe("getFilterOptions", () => {
  it("reports only tracked services that have active titles", async () => {
    await seedProvider(8, "Netflix", "netflix");
    await seedProvider(10, "Amazon Video", "amazon-video", false);
    await seedGenre(28, "Action");

    await seedTitle(pg, { id: 1, title: "Live" });
    await seedTitle(pg, { id: 2, title: "Gone", isActive: false });
    await link(1, 8, "flatrate");
    await link(2, 8, "flatrate");
    await link(1, 10, "buy");

    const options = await getFilterOptions(db);

    expect(options.services).toEqual([{ groupKey: "netflix", count: 1 }]);
    expect(options.genres).toEqual([{ id: 28, name: "Action" }]);
  });
});
