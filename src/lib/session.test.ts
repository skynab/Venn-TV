import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";

import { createTestDb, seedTitle } from "@/test/db";
import type { AnyDb } from "./matching";
import {
  clearRating,
  createSession,
  getOwnRatings,
  getParticipantByToken,
  getSessionByCode,
  joinSession,
  listParticipants,
  saveRating,
  SessionNotFoundError,
} from "./session";

let db: AnyDb;
let pg: PGlite;

beforeEach(async () => {
  const created = await createTestDb();
  db = created.db as unknown as AnyDb;
  pg = created.pglite;
});

describe("createSession", () => {
  it("mints a session with an owner participant", async () => {
    const identity = await createSession(db);

    expect(identity.code).toHaveLength(10);
    expect(identity.token).toBeTruthy();

    const people = await listParticipants(db, identity.sessionId);
    expect(people).toHaveLength(1);
    expect(people[0].isOwner).toBe(true);
  });

  it("gives every session a distinct code", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 10; i++) {
      codes.add((await createSession(db)).code);
    }
    expect(codes.size).toBe(10);
  });

  // Codes get read aloud and retyped, so ambiguous glyphs are excluded.
  it("avoids visually ambiguous characters in codes", async () => {
    for (let i = 0; i < 20; i++) {
      const { code } = await createSession(db);
      expect(code).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{10}$/);
    }
  });
});

describe("joinSession", () => {
  it("adds a second participant with their own secret", async () => {
    const owner = await createSession(db);
    const guest = await joinSession(db, owner.code);

    expect(guest.sessionId).toBe(owner.sessionId);
    expect(guest.participantId).not.toBe(owner.participantId);
    // Each person's write credential must be distinct.
    expect(guest.token).not.toBe(owner.token);

    expect(await listParticipants(db, owner.sessionId)).toHaveLength(2);
  });

  it("accepts codes regardless of case or stray whitespace", async () => {
    const owner = await createSession(db);
    const guest = await joinSession(db, `  ${owner.code.toUpperCase()}  `);
    expect(guest.sessionId).toBe(owner.sessionId);
  });

  it("rejects an unknown code", async () => {
    await expect(joinSession(db, "nosuchcode")).rejects.toBeInstanceOf(
      SessionNotFoundError,
    );
  });

  it("supports more than two people", async () => {
    const owner = await createSession(db);
    await joinSession(db, owner.code);
    await joinSession(db, owner.code);
    expect(await listParticipants(db, owner.sessionId)).toHaveLength(3);
  });
});

describe("getParticipantByToken", () => {
  it("resolves a valid token within its own session", async () => {
    const owner = await createSession(db);
    const found = await getParticipantByToken(
      db,
      owner.sessionId,
      owner.token,
    );
    expect(found?.id).toBe(owner.participantId);
  });

  // The check the whole no-accounts model rests on: holding a valid token for
  // one session must not grant write access to another.
  it("refuses a token belonging to a different session", async () => {
    const sessionA = await createSession(db);
    const sessionB = await createSession(db);

    const found = await getParticipantByToken(
      db,
      sessionB.sessionId,
      sessionA.token,
    );
    expect(found).toBeNull();
  });

  it("refuses a missing or bogus token", async () => {
    const owner = await createSession(db);
    expect(
      await getParticipantByToken(db, owner.sessionId, undefined),
    ).toBeNull();
    expect(
      await getParticipantByToken(
        db,
        owner.sessionId,
        "00000000-0000-0000-0000-000000000000",
      ),
    ).toBeNull();
  });

  it("does not accept the shareable code as a write credential", async () => {
    const owner = await createSession(db);
    // The code is public; it must never authorize a write. It is also not a
    // uuid, so this doubles as the malformed-input case.
    expect(
      await getParticipantByToken(db, owner.sessionId, owner.code),
    ).toBeNull();
  });

  // Cookies are attacker-controlled. A junk value must read as "not signed in"
  // rather than raise a database error and 500 the request.
  it("returns null for malformed tokens instead of throwing", async () => {
    const owner = await createSession(db);
    for (const junk of ["", "not-a-uuid", "'; drop table participants; --"]) {
      expect(
        await getParticipantByToken(db, owner.sessionId, junk),
      ).toBeNull();
    }
  });
});

describe("saveRating", () => {
  beforeEach(async () => {
    await seedTitle(pg, { id: 1, title: "A Movie" });
  });

  it("stores and then updates a rating in place", async () => {
    const owner = await createSession(db);

    await saveRating(db, owner.participantId, 1, 2);
    expect((await getOwnRatings(db, owner.participantId)).get(1)).toEqual({
      score: 2,
      revisit: false,
    });

    // Changing your mind must overwrite, not duplicate.
    await saveRating(db, owner.participantId, 1, -1);
    const own = await getOwnRatings(db, owner.participantId);
    expect(own.get(1)?.score).toBe(-1);
    expect(own.size).toBe(1);
  });

  it("records the revisit flag", async () => {
    const owner = await createSession(db);
    await saveRating(db, owner.participantId, 1, 1, true);
    expect((await getOwnRatings(db, owner.participantId)).get(1)?.revisit).toBe(
      true,
    );
  });

  it("rejects scores outside the four faces before hitting the database", async () => {
    const owner = await createSession(db);
    await expect(saveRating(db, owner.participantId, 1, 3)).rejects.toThrow(
      /Invalid rating score/,
    );
  });

  it("keeps each participant's ratings separate", async () => {
    const owner = await createSession(db);
    const guest = await joinSession(db, owner.code);

    await saveRating(db, owner.participantId, 1, 2);
    await saveRating(db, guest.participantId, 1, -1);

    expect((await getOwnRatings(db, owner.participantId)).get(1)?.score).toBe(2);
    expect((await getOwnRatings(db, guest.participantId)).get(1)?.score).toBe(
      -1,
    );
  });
});

describe("clearRating", () => {
  it("removes only that participant's rating", async () => {
    await seedTitle(pg, { id: 1, title: "A Movie" });
    const owner = await createSession(db);
    const guest = await joinSession(db, owner.code);

    await saveRating(db, owner.participantId, 1, 1);
    await saveRating(db, guest.participantId, 1, 1);
    await clearRating(db, owner.participantId, 1);

    expect((await getOwnRatings(db, owner.participantId)).size).toBe(0);
    expect((await getOwnRatings(db, guest.participantId)).size).toBe(1);
  });
});

describe("listParticipants", () => {
  it("reports how much each person has rated", async () => {
    await seedTitle(pg, { id: 1, title: "One" });
    await seedTitle(pg, { id: 2, title: "Two" });

    const owner = await createSession(db);
    const guest = await joinSession(db, owner.code);

    await saveRating(db, owner.participantId, 1, 1);
    await saveRating(db, owner.participantId, 2, 1);
    await saveRating(db, guest.participantId, 1, 0);

    const people = await listParticipants(db, owner.sessionId);
    expect(people.map((p) => p.ratingCount)).toEqual([2, 1]);
  });
});

describe("getSessionByCode", () => {
  it("returns null rather than throwing for an unknown code", async () => {
    expect(await getSessionByCode(db, "doesnotexist")).toBeNull();
  });
});
