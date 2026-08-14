import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";

import {
  RATING_EXCITED,
  RATING_FROWN,
  RATING_NEUTRAL,
  RATING_SMILE,
} from "@/db/schema";
import { createTestDb, seedTitle } from "@/test/db";
import { getCatchUpDeck, getMatches, type AnyDb } from "./matching";
import {
  createSession,
  getParticipantByToken,
  joinSession,
  saveRating,
} from "./session";

/**
 * The whole product in one test: person A rates, shares the code, person B
 * catches up, and the ranked overlap comes out the far end.
 */
describe("two-person session journey", () => {
  let db: AnyDb;
  let pg: PGlite;

  beforeEach(async () => {
    const created = await createTestDb();
    db = created.db as unknown as AnyDb;
    pg = created.pglite;

    await seedTitle(pg, { id: 1, title: "Mutual Favourite", rtScore: 95 });
    await seedTitle(pg, { id: 2, title: "Bob Vetoes This", rtScore: 88 });
    await seedTitle(pg, { id: 3, title: "Lukewarm Both", rtScore: 70 });
    await seedTitle(pg, { id: 4, title: "Alice Never Saw It", rtScore: 99 });
  });

  it("runs end to end", async () => {
    // 1. Alice starts a session and rates three titles.
    const alice = await createSession(db);
    await saveRating(db, alice.participantId, 1, RATING_EXCITED);
    await saveRating(db, alice.participantId, 2, RATING_SMILE);
    await saveRating(db, alice.participantId, 3, RATING_NEUTRAL);

    // Alone, there is no one to catch up with.
    expect(await getCatchUpDeck(db, alice.sessionId, alice.participantId)).toEqual(
      [],
    );

    // 2. Bob opens the code and joins with his own credential.
    const bob = await joinSession(db, alice.code);
    expect(bob.token).not.toBe(alice.token);

    // 3. Bob's catch-up deck is exactly what Alice rated, in her order.
    expect(await getCatchUpDeck(db, alice.sessionId, bob.participantId)).toEqual(
      [1, 2, 3],
    );

    // 4. Bob works through the deck, vetoing one.
    await saveRating(db, bob.participantId, 1, RATING_SMILE);
    await saveRating(db, bob.participantId, 2, RATING_FROWN);
    await saveRating(db, bob.participantId, 3, RATING_NEUTRAL);

    expect(await getCatchUpDeck(db, alice.sessionId, bob.participantId)).toEqual(
      [],
    );

    // 5. The overlap: veto removed, ranked by enthusiasm.
    const matches = await getMatches(db, alice.sessionId);
    expect(matches.map((m) => m.title)).toEqual([
      "Mutual Favourite",
      "Lukewarm Both",
    ]);
    expect(matches[0].totalScore).toBe(3);

    // 6. Bob free-browses and rates something new. It lands in Alice's queue
    //    without any explicit invitation — this is why no deck table exists.
    await saveRating(db, bob.participantId, 4, RATING_EXCITED);
    expect(
      await getCatchUpDeck(db, alice.sessionId, alice.participantId),
    ).toEqual([4]);

    // Not a match until Alice weighs in too.
    expect(
      (await getMatches(db, alice.sessionId)).map((m) => m.title),
    ).not.toContain("Alice Never Saw It");

    await saveRating(db, alice.participantId, 4, RATING_EXCITED);
    const finalMatches = await getMatches(db, alice.sessionId);
    expect(finalMatches[0].title).toBe("Alice Never Saw It");
    expect(finalMatches[0].totalScore).toBe(4);
  });

  it("keeps a second session's credential useless against the first", async () => {
    const alice = await createSession(db);
    const stranger = await createSession(db);

    // A perfectly valid token — for the wrong room.
    expect(
      await getParticipantByToken(db, alice.sessionId, stranger.token),
    ).toBeNull();

    // And Alice's own still works, so the check is not simply rejecting all.
    expect(
      await getParticipantByToken(db, alice.sessionId, alice.token),
    ).not.toBeNull();
  });
});
