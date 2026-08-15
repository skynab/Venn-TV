import { z } from "zod";

/**
 * Server-side environment. Never import this from a client component.
 *
 * Scripts and the Next.js runtime share this module, so every variable is
 * validated lazily: `next build` should not require TMDB/OMDb credentials, and
 * the ingest scripts should not require anything the web app needs.
 */

const nonEmpty = z.string().min(1);

/**
 * A missing credential is a setup problem, not a crash. Scripts catch this
 * specifically so CI shows the fix rather than a stack trace through Drizzle.
 *
 * Note that an unset GitHub Actions secret arrives as an empty string rather
 * than as undefined, which is why the check is for emptiness, not presence.
 */
export class ConfigError extends Error {
  constructor(
    readonly key: string,
    hint: string,
  ) {
    super(`Missing or invalid env var ${key}. ${hint}`);
    this.name = "ConfigError";
  }
}

function read<T>(key: string, schema: z.ZodType<T>, hint: string): T {
  const parsed = schema.safeParse(process.env[key]);
  if (!parsed.success) {
    throw new ConfigError(key, hint);
  }
  return parsed.data;
}

export function databaseUrl(): string {
  return read(
    "DATABASE_URL",
    nonEmpty,
    "Set it to your Neon pooled connection string (see .env.example).",
  );
}

export function tmdbApiToken(): string {
  return read(
    "TMDB_API_TOKEN",
    nonEmpty,
    "Create a v4 read access token at https://www.themoviedb.org/settings/api.",
  );
}

export function omdbApiKey(): string {
  return read(
    "OMDB_API_KEY",
    nonEmpty,
    "Get a key at http://www.omdbapi.com/apikey.aspx.",
  );
}

export function watchRegion(): string {
  return process.env.TMDB_WATCH_REGION?.trim() || "US";
}
