import "server-only";
import { cookies } from "next/headers";

/**
 * The participant token lives in an httpOnly cookie scoped per session code,
 * so one person can be in several sessions at once without them colliding.
 *
 * httpOnly matters here: the token is a write credential, and there is no
 * reason for client JavaScript to ever read it.
 */
const MAX_AGE_SECONDS = 60 * 60 * 24 * 180; // 180 days

function cookieName(code: string): string {
  return `vt_${code}`;
}

export async function readParticipantToken(
  code: string,
): Promise<string | undefined> {
  const store = await cookies();
  return store.get(cookieName(code))?.value;
}

export async function writeParticipantToken(code: string, token: string) {
  const store = await cookies();
  store.set(cookieName(code), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function clearParticipantToken(code: string) {
  const store = await cookies();
  store.delete(cookieName(code));
}
