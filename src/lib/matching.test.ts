import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";

import {
  createTestDb,
  rate,
  seedParticipant,
  seedSession,
  seedTitle,
} from "@/test/db";
import {
  RATING_EXCITED,
  RATING_FROWN,
  RATING_NEUTRAL,
  RATING_SMILE,
} from "@/db/schema";
import { getCatchUpDeck, getMatches, type AnyDb } from "./matching";

let db: AnyDb;
let pg: PGlite;
let sessionId: string;
let alice: string;
let bob: string;

beforeEach(async () => {
  const created = await createTestDb();
  db = created.db as unknown as AnyDb;
  pg = created.pglite;

  sessionId = await seedSession(pg);
  alice = await seedParticipant(pg, sessionId, true);
  bob = await seedParticipant(pg, sessionId);
});

describe("getMatches", () => {
  it("excludes anything either person frowned at", async () => {
    await seedTitle(pg, { id: 1, title: "Aliced Loved It" });
    await seedTitle(pg, { id: 2, title: "Mutual Yes" });

    // Alice is enthusiastic, Bob vetoes. The veto wins.
    await rate(pg, alice, 1, RATING_EXCITED);
    await rate(pg, bob, 1, RATING_FROWN);

    await rate(pg, alice, 2, RATING_SMILE);
    await rate(pg, bob, 2, RATING_SMILE);

    const matches = await getMatches(db, sessionId);

    expect(matches.map((m) => m.title)).toEqual(["Mutual Yes"]);
  });

  it("ignores titles only one person has rated", async () => {
    await seedTitle(pg, { id: 1, title: "Only Alice Rated" });
    await rate(pg, alice, 1, RATING_EXCITED);

    expect(await getMatches(db, sessionId)).toHaveLength(0);
  });

  // The tie-break that makes the ranking feel right rather than merely correct.
  it("ranks mutual interest above one-sided enthusiasm at equal totals", async () => {
    await seedTitle(pg, { id: 1, title: "Lopsided" });
    await seedTitle(pg, { id: 2, title: "Mutual" });

    // Both total 2.
    await rate(pg, alice, 1, RATING_EXCITED);
    await rate(pg, bob, 1, RATING_NEUTRAL);
    await rate(pg, alice, 2, RATING_SMILE);
    await rate(pg, bob, 2, RATING_SMILE);

    const matches = await getMatches(db, sessionId);

    expect(matches.map((m) => m.title)).toEqual(["Mutual", "Lopsided"]);
    expect(matches[0].floorScore).toBe(1);
    expect(matches[1].floorScore).toBe(0);
  });

  it("ranks by total enthusiasm first", async () => {
    await seedTitle(pg, { id: 1, title: "Both Neutral" });
    await seedTitle(pg, { id: 2, title: "Both Excited" });

    await rate(pg, alice, 1, RATING_NEUTRAL);
    await rate(pg, bob, 1, RATING_NEUTRAL);
    await rate(pg, alice, 2, RATING_EXCITED);
    await rate(pg, bob, 2, RATING_EXCITED);

    const matches = await getMatches(db, sessionId);
    expect(matches.map((m) => m.title)).toEqual([
      "Both Excited",
      "Both Neutral",
    ]);
  });

  it("breaks remaining ties on critic score, preferring RT", async () => {
    await seedTitle(pg, { id: 1, title: "Poorly Reviewed", rtScore: 30 });
    await seedTitle(pg, { id: 2, title: "Well Reviewed", rtScore: 95 });

    for (const id of [1, 2]) {
      await rate(pg, alice, id, RATING_SMILE);
      await rate(pg, bob, id, RATING_SMILE);
    }

    const matches = await getMatches(db, sessionId);
    expect(matches.map((m) => m.title)).toEqual([
      "Well Reviewed",
      "Poorly Reviewed",
    ]);
  });

  it("falls back to IMDb then TMDB when RT is missing", async () => {
    await seedTitle(pg, { id: 1, title: "No RT, Low IMDb", imdbRating: 5.0 });
    await seedTitle(pg, { id: 2, title: "No RT, High IMDb", imdbRating: 9.0 });

    for (const id of [1, 2]) {
      await rate(pg, alice, id, RATING_SMILE);
      await rate(pg, bob, id, RATING_SMILE);
    }

    const matches = await getMatches(db, sessionId);
    expect(matches[0].title).toBe("No RT, High IMDb");
  });

  it("hides titles that are no longer on any service", async () => {
    await seedTitle(pg, { id: 1, title: "Gone From Streaming", isActive: false });
    await rate(pg, alice, 1, RATING_SMILE);
    await rate(pg, bob, 1, RATING_SMILE);

    expect(await getMatches(db, sessionId)).toHaveLength(0);
    expect(await getMatches(db, sessionId, { onlyActive: false })).toHaveLength(
      1,
    );
  });

  it("boosts returning series both people flagged for revisit", async () => {
    await seedTitle(pg, {
      id: 1,
      title: "Returning Show",
      mediaType: "tv",
      seriesStatus: "Returning Series",
    });
    await seedTitle(pg, { id: 2, title: "Plain Movie" });

    // Equal raw totals; only the revisit flag separates them.
    await rate(pg, alice, 1, RATING_SMILE, { revisit: true });
    await rate(pg, bob, 1, RATING_SMILE, { revisit: true });
    await rate(pg, alice, 2, RATING_SMILE);
    await rate(pg, bob, 2, RATING_SMILE);

    const matches = await getMatches(db, sessionId);
    expect(matches.map((m) => m.title)).toEqual([
      "Returning Show",
      "Plain Movie",
    ]);
    expect(matches[0].mutualRevisit).toBe(true);
  });

  it("does not boost an ended series, however much both want more", async () => {
    await seedTitle(pg, {
      id: 1,
      title: "Ended Show",
      mediaType: "tv",
      seriesStatus: "Ended",
      rtScore: 10,
    });
    await seedTitle(pg, { id: 2, title: "Plain Movie", rtScore: 90 });

    await rate(pg, alice, 1, RATING_SMILE, { revisit: true });
    await rate(pg, bob, 1, RATING_SMILE, { revisit: true });
    await rate(pg, alice, 2, RATING_SMILE);
    await rate(pg, bob, 2, RATING_SMILE);

    const matches = await getMatches(db, sessionId);
    // Falls through to the critic-score tie-break, unboosted.
    expect(matches[0].title).toBe("Plain Movie");
  });

  it("requires a revisit flag from everyone, not just one person", async () => {
    await seedTitle(pg, {
      id: 1,
      title: "Half Revisit",
      mediaType: "tv",
      seriesStatus: "Returning Series",
      rtScore: 10,
    });
    await seedTitle(pg, { id: 2, title: "Plain Movie", rtScore: 90 });

    await rate(pg, alice, 1, RATING_SMILE, { revisit: true });
    await rate(pg, bob, 1, RATING_SMILE, { revisit: false });
    await rate(pg, alice, 2, RATING_SMILE);
    await rate(pg, bob, 2, RATING_SMILE);

    const matches = await getMatches(db, sessionId);
    expect(matches[0].title).toBe("Plain Movie");
  });

  it("scales past two people", async () => {
    const carol = await seedParticipant(pg, sessionId);
    await seedTitle(pg, { id: 1, title: "All Three In" });
    await seedTitle(pg, { id: 2, title: "Carol Has Not Rated" });
    await seedTitle(pg, { id: 3, title: "Carol Vetoed" });

    for (const p of [alice, bob, carol]) await rate(pg, p, 1, RATING_SMILE);
    for (const p of [alice, bob]) await rate(pg, p, 2, RATING_EXCITED);
    for (const p of [alice, bob]) await rate(pg, p, 3, RATING_EXCITED);
    await rate(pg, carol, 3, RATING_FROWN);

    const matches = await getMatches(db, sessionId);
    expect(matches.map((m) => m.title)).toEqual(["All Three In"]);
    expect(matches[0].raterCount).toBe(3);
  });

  it("keeps sessions isolated from each other", async () => {
    const otherSession = await seedSession(pg, "other1");
    const dave = await seedParticipant(pg, otherSession, true);

    await seedTitle(pg, { id: 1, title: "Dave's Pick" });
    await rate(pg, dave, 1, RATING_EXCITED);

    expect(await getMatches(db, sessionId)).toHaveLength(0);
  });
});

describe("getCatchUpDeck", () => {
  it("returns what the other person rated, in the order they rated it", async () => {
    await seedTitle(pg, { id: 1, title: "First" });
    await seedTitle(pg, { id: 2, title: "Second" });
    await seedTitle(pg, { id: 3, title: "Third" });

    await rate(pg, alice, 3, RATING_SMILE, {
      createdAt: "2026-01-01T00:00:00Z",
    });
    await rate(pg, alice, 1, RATING_SMILE, {
      createdAt: "2026-01-02T00:00:00Z",
    });
    await rate(pg, alice, 2, RATING_SMILE, {
      createdAt: "2026-01-03T00:00:00Z",
    });

    expect(await getCatchUpDeck(db, sessionId, bob)).toEqual([3, 1, 2]);
  });

  it("drops titles the participant has already rated", async () => {
    await seedTitle(pg, { id: 1, title: "Already Done" });
    await seedTitle(pg, { id: 2, title: "Still Pending" });

    await rate(pg, alice, 1, RATING_SMILE);
    await rate(pg, alice, 2, RATING_SMILE);
    await rate(pg, bob, 1, RATING_NEUTRAL);

    expect(await getCatchUpDeck(db, sessionId, bob)).toEqual([2]);
  });

  it("includes titles the other person frowned at, so both can weigh in", async () => {
    await seedTitle(pg, { id: 1, title: "Alice Hated It" });
    await rate(pg, alice, 1, RATING_FROWN);

    expect(await getCatchUpDeck(db, sessionId, bob)).toEqual([1]);
  });

  it("is empty for the first person in a fresh session", async () => {
    await seedTitle(pg, { id: 1, title: "Unrated" });
    expect(await getCatchUpDeck(db, sessionId, alice)).toEqual([]);
  });

  // Free-browse additions flow back into the other person's queue for free —
  // this is why the design needs no separate deck table.
  it("picks up titles rated during free browse", async () => {
    await seedTitle(pg, { id: 1, title: "Shared Deck" });
    await seedTitle(pg, { id: 2, title: "Bob Found This Later" });

    await rate(pg, alice, 1, RATING_SMILE);
    await rate(pg, bob, 1, RATING_SMILE);
    await rate(pg, bob, 2, RATING_EXCITED);

    expect(await getCatchUpDeck(db, sessionId, alice)).toEqual([2]);
  });
});

describe("score constraint", () => {
  it("rejects scores outside the four faces", async () => {
    await seedTitle(pg, { id: 1, title: "Anything" });
    await expect(rate(pg, alice, 1, 5)).rejects.toThrow();
    await expect(rate(pg, alice, 1, -2)).rejects.toThrow();
  });
});
