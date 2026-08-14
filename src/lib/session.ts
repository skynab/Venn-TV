import { and, eq, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";

import { participants, ratings, sessions } from "@/db/schema";
import type { AnyDb } from "./matching";

/**
 * Shareable codes avoid characters that get misread out loud or in a
 * screenshot: no 0/O, no 1/I/l. Ten characters from a 30-symbol alphabet is
 * ~49 bits, which is far past guessable.
 */
const CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const generateCode = customAlphabet(CODE_ALPHABET, 10);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SessionIdentity {
  sessionId: string;
  code: string;
  participantId: string;
  /** Secret. Belongs in an httpOnly cookie and nowhere else. */
  token: string;
}

export class SessionNotFoundError extends Error {
  constructor(code: string) {
    super(`No session with code ${code}`);
    this.name = "SessionNotFoundError";
  }
}

export async function createSession(db: AnyDb): Promise<SessionIdentity> {
  // Collisions are vanishingly unlikely, but a unique-violation crash on
  // "start a session" would be a miserable first impression.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    try {
      const [session] = await db
        .insert(sessions)
        .values({ code })
        .returning({ id: sessions.id, code: sessions.code });

      const [participant] = await db
        .insert(participants)
        .values({ sessionId: session.id, isOwner: true })
        .returning({ id: participants.id, token: participants.token });

      return {
        sessionId: session.id,
        code: session.code,
        participantId: participant.id,
        token: participant.token,
      };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  throw new Error("Could not allocate a unique session code");
}

/** Adds a new person to an existing session and mints their own secret. */
export async function joinSession(
  db: AnyDb,
  code: string,
): Promise<SessionIdentity> {
  const session = await getSessionByCode(db, code);
  if (!session) throw new SessionNotFoundError(code);

  const [participant] = await db
    .insert(participants)
    .values({ sessionId: session.id, isOwner: false })
    .returning({ id: participants.id, token: participants.token });

  await touchSession(db, session.id);

  return {
    sessionId: session.id,
    code: session.code,
    participantId: participant.id,
    token: participant.token,
  };
}

export async function getSessionByCode(db: AnyDb, code: string) {
  const [session] = await db
    .select({ id: sessions.id, code: sessions.code })
    .from(sessions)
    .where(eq(sessions.code, code.trim().toLowerCase()))
    .limit(1);
  return session ?? null;
}

/**
 * Resolves the caller's identity from their secret token.
 *
 * The token must belong to the session being acted on — otherwise a valid
 * token from session A could be used to write into session B. This is the
 * single check that makes the whole no-accounts model safe, so it lives in one
 * place and every write goes through it.
 */
export async function getParticipantByToken(
  db: AnyDb,
  sessionId: string,
  token: string | undefined,
) {
  // `token` is a uuid column, so Postgres raises 22P02 on anything that is not
  // one. Cookies are attacker-controlled, and a malformed value should read as
  // "not authenticated" rather than crash the request.
  if (!token || !UUID_PATTERN.test(token)) return null;

  const [participant] = await db
    .select({
      id: participants.id,
      sessionId: participants.sessionId,
      isOwner: participants.isOwner,
      displayName: participants.displayName,
    })
    .from(participants)
    .where(
      and(eq(participants.token, token), eq(participants.sessionId, sessionId)),
    )
    .limit(1);

  return participant ?? null;
}

export async function listParticipants(db: AnyDb, sessionId: string) {
  return db
    .select({
      id: participants.id,
      isOwner: participants.isOwner,
      displayName: participants.displayName,
      ratingCount: sql<number>`(
        select count(*)::int from ratings r
        where r.participant_id = ${participants.id}
      )`,
    })
    .from(participants)
    .where(eq(participants.sessionId, sessionId))
    .orderBy(participants.joinedAt);
}

export async function saveRating(
  db: AnyDb,
  participantId: string,
  titleId: number,
  score: number,
  revisit = false,
) {
  if (![-1, 0, 1, 2].includes(score)) {
    throw new Error(`Invalid rating score: ${score}`);
  }

  await db
    .insert(ratings)
    .values({ participantId, titleId, score, revisit })
    .onConflictDoUpdate({
      target: [ratings.participantId, ratings.titleId],
      set: {
        score: sql`excluded.score`,
        revisit: sql`excluded.revisit`,
        updatedAt: new Date(),
      },
    });
}

export async function clearRating(
  db: AnyDb,
  participantId: string,
  titleId: number,
) {
  await db
    .delete(ratings)
    .where(
      and(
        eq(ratings.participantId, participantId),
        eq(ratings.titleId, titleId),
      ),
    );
}

/** This participant's own ratings, for showing current state in the UI. */
export async function getOwnRatings(
  db: AnyDb,
  participantId: string,
): Promise<Map<number, { score: number; revisit: boolean }>> {
  const rows = await db
    .select({
      titleId: ratings.titleId,
      score: ratings.score,
      revisit: ratings.revisit,
    })
    .from(ratings)
    .where(eq(ratings.participantId, participantId));

  return new Map(
    rows.map((r) => [r.titleId, { score: r.score, revisit: r.revisit }]),
  );
}

export async function touchSession(db: AnyDb, sessionId: string) {
  await db
    .update(sessions)
    .set({ lastActiveAt: new Date() })
    .where(eq(sessions.id, sessionId));
}

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === "23505" || /unique/i.test(String(err));
}
