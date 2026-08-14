"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getDb } from "@/db";
import { getMatches } from "@/lib/matching";
import {
  clearRating,
  createSession,
  getParticipantByToken,
  getSessionByCode,
  joinSession,
  listParticipants,
  saveRating,
  touchSession,
} from "@/lib/session";
import {
  readParticipantToken,
  writeParticipantToken,
} from "@/lib/session-cookie";

export async function startSessionAction() {
  const db = await getDb();
  const identity = await createSession(db);
  await writeParticipantToken(identity.code, identity.token);
  redirect(`/s/${identity.code}`);
}

/**
 * Opens a session by code. Joining is idempotent per browser: if this browser
 * already holds a valid token for the session, it reuses it rather than
 * minting a second participant — otherwise refreshing the invite link would
 * silently create a third person in the room.
 */
export interface JoinState {
  error?: string;
}

export async function joinSessionAction(
  _prevState: JoinState,
  formData: FormData,
): Promise<JoinState> {
  const rawCode = String(formData.get("code") ?? "")
    .trim()
    .toLowerCase();
  if (!rawCode) return { error: "Enter a code." };

  const db = await getDb();
  const session = await getSessionByCode(db, rawCode);
  if (!session) return { error: "No session with that code." };

  const existingToken = await readParticipantToken(session.code);
  const existing = await getParticipantByToken(db, session.id, existingToken);

  if (!existing) {
    const identity = await joinSession(db, session.code);
    await writeParticipantToken(identity.code, identity.token);
  }

  redirect(`/s/${session.code}`);
}

/**
 * Every rating write resolves the caller from their httpOnly token and checks
 * it belongs to this session. The shareable code alone is never sufficient —
 * that is what stops anyone with the link overwriting their friend's ratings.
 */
export async function rateAction(input: {
  code: string;
  titleId: number;
  score: number;
  revisit?: boolean;
}) {
  const db = await getDb();

  const session = await getSessionByCode(db, input.code);
  if (!session) return { error: "Session not found." };

  const token = await readParticipantToken(session.code);
  const participant = await getParticipantByToken(db, session.id, token);
  if (!participant) {
    return { error: "You are not part of this session." };
  }

  await saveRating(
    db,
    participant.id,
    input.titleId,
    input.score,
    input.revisit ?? false,
  );
  await touchSession(db, session.id);

  revalidatePath(`/s/${session.code}`);
  revalidatePath(`/s/${session.code}/results`);
  return { ok: true as const };
}

export async function unrateAction(input: { code: string; titleId: number }) {
  const db = await getDb();

  const session = await getSessionByCode(db, input.code);
  if (!session) return { error: "Session not found." };

  const token = await readParticipantToken(session.code);
  const participant = await getParticipantByToken(db, session.id, token);
  if (!participant) {
    return { error: "You are not part of this session." };
  }

  await clearRating(db, participant.id, input.titleId);
  revalidatePath(`/s/${session.code}`);
  revalidatePath(`/s/${session.code}/results`);
  return { ok: true as const };
}

export interface SessionParticipant {
  id: string;
  isOwner: boolean;
  ratingCount: number;
}

export type SessionStatus =
  | { ok: false; error: string }
  | { ok: true; people: SessionParticipant[]; matchCount: number };

/**
 * Live counts for the session bar.
 *
 * Two people rate at the same time, so a page loaded before your friend joined
 * would otherwise claim "waiting for someone to join" all evening. The bar
 * polls this rather than calling router.refresh(), which would re-render the
 * whole grid underneath someone mid-rating.
 *
 * A server action rather than a route handler: Next gives route handlers their
 * own server bundle, and with the PGlite dev driver that means a second
 * instance on the same data directory, which aborts its WASM runtime. Actions
 * share the pages' module graph, so there is one connection either way.
 *
 * Counts only — the session code already grants read access to the room.
 */
export async function sessionStatusAction(
  code: string,
): Promise<SessionStatus> {
  const db = await getDb();

  const session = await getSessionByCode(db, code);
  if (!session) return { ok: false, error: "Session not found." };

  const [people, matches] = await Promise.all([
    listParticipants(db, session.id),
    getMatches(db, session.id),
  ]);

  return {
    ok: true,
    people: people.map((p) => ({
      id: p.id,
      isOwner: p.isOwner,
      ratingCount: p.ratingCount,
    })),
    matchCount: matches.length,
  };
}
