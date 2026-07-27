import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  serial,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

export const mediaType = pgEnum("media_type", ["movie", "tv"]);

/**
 * How a title is available on a service. `flatrate` is "included with your
 * subscription" and is the only type shown by default — the rest exist so the
 * UI can optionally surface rent/buy options.
 */
export const offerType = pgEnum("offer_type", [
  "flatrate",
  "free",
  "ads",
  "rent",
  "buy",
]);

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export const titles = pgTable(
  "titles",
  {
    id: serial("id").primaryKey(),
    tmdbId: integer("tmdb_id").notNull(),
    mediaType: mediaType("media_type").notNull(),

    /** Join key for OMDb. Null for the small number of titles TMDB lacks it for. */
    imdbId: text("imdb_id"),

    title: text("title").notNull(),
    originalTitle: text("original_title"),
    overview: text("overview"),
    posterPath: text("poster_path"),
    backdropPath: text("backdrop_path"),
    releaseYear: integer("release_year"),

    tmdbRating: real("tmdb_rating"),
    tmdbVoteCount: integer("tmdb_vote_count"),

    // OMDb-sourced; null until the enrichment job reaches this title.
    imdbRating: real("imdb_rating"),
    imdbVotes: integer("imdb_votes"),
    /** Rotten Tomatoes tomatometer, 0-100. */
    rtScore: smallint("rt_score"),
    metacritic: smallint("metacritic"),

    /** Movies only. */
    runtimeMinutes: integer("runtime_minutes"),
    // TV only.
    numberOfSeasons: integer("number_of_seasons"),
    numberOfEpisodes: integer("number_of_episodes"),
    avgEpisodeRuntime: integer("avg_episode_runtime"),

    /**
     * Total minutes to watch the whole thing: `runtime` for movies,
     * `avgEpisodeRuntime * numberOfEpisodes` for series. Denormalized so the
     * "total watch time" sort is a plain indexed column scan.
     */
    totalRuntimeMinutes: integer("total_runtime_minutes"),

    /** TMDB series status: 'Returning Series' | 'Ended' | 'Canceled' | ... */
    seriesStatus: text("series_status"),

    popularity: doublePrecision("popularity"),

    /** Set false when a title no longer appears on any tracked service. */
    isActive: boolean("is_active").notNull().default(true),

    metadataUpdatedAt: timestamp("metadata_updated_at", { withTimezone: true }),
    providersUpdatedAt: timestamp("providers_updated_at", {
      withTimezone: true,
    }),
    ratingsUpdatedAt: timestamp("ratings_updated_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("titles_tmdb_id_media_type_key").on(t.tmdbId, t.mediaType),
    index("titles_imdb_id_idx").on(t.imdbId),
    index("titles_popularity_idx").on(t.popularity),
    index("titles_rt_score_idx").on(t.rtScore),
    index("titles_imdb_rating_idx").on(t.imdbRating),
    index("titles_tmdb_rating_idx").on(t.tmdbRating),
    index("titles_total_runtime_idx").on(t.totalRuntimeMinutes),
    index("titles_seasons_idx").on(t.numberOfSeasons),
    index("titles_release_year_idx").on(t.releaseYear),
    index("titles_active_media_type_idx").on(t.isActive, t.mediaType),
    // Drives the OMDb enrichment queue: "active titles still missing scores".
    index("titles_ratings_backfill_idx").on(t.ratingsUpdatedAt, t.popularity),
    // Drives the tiered provider refresh: least-recently-refreshed first.
    index("titles_providers_refresh_idx").on(t.providersUpdatedAt),
  ],
);

export const genres = pgTable("genres", {
  /** TMDB genre id. */
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
});

export const titleGenres = pgTable(
  "title_genres",
  {
    titleId: integer("title_id")
      .notNull()
      .references(() => titles.id, { onDelete: "cascade" }),
    genreId: integer("genre_id")
      .notNull()
      .references(() => genres.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.genreId] }),
    index("title_genres_genre_idx").on(t.genreId),
  ],
);

export const providers = pgTable(
  "providers",
  {
    /** TMDB provider id. */
    id: integer("id").primaryKey(),
    name: text("name").notNull(),
    logoPath: text("logo_path"),
    displayPriority: integer("display_priority"),

    /**
     * Canonical service key. TMDB splits one real subscription across several
     * provider ids ("Netflix", "Netflix basic with Ads", "Netflix Kids"), so
     * the UI filters on this rather than on `id`.
     */
    groupKey: text("group_key").notNull(),

    /** Whether this group is offered as one of the services we surface. */
    isTracked: boolean("is_tracked").notNull().default(false),
  },
  (t) => [index("providers_group_key_idx").on(t.groupKey)],
);

export const titleProviders = pgTable(
  "title_providers",
  {
    titleId: integer("title_id")
      .notNull()
      .references(() => titles.id, { onDelete: "cascade" }),
    providerId: integer("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "cascade" }),
    region: text("region").notNull(),
    offerType: offerType("offer_type").notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.titleId, t.providerId, t.region, t.offerType],
    }),
    index("title_providers_lookup_idx").on(
      t.providerId,
      t.region,
      t.offerType,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Sessions — no user accounts
// ---------------------------------------------------------------------------

/**
 * A matching room. `code` is the short string people share; it grants join and
 * read access to the room. It is deliberately NOT sufficient to write ratings —
 * see `participants.token`.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique("sessions_code_key").on(t.code)],
);

/**
 * One person inside a session.
 *
 * `token` is a per-participant secret held only in that person's httpOnly
 * cookie. It is the sole authority for writing ratings. Keeping it distinct
 * from `sessions.code` is what stops anyone holding the shared link from
 * overwriting their friend's ratings.
 */
export const participants = pgTable(
  "participants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    token: uuid("token").notNull().defaultRandom(),
    displayName: text("display_name"),
    isOwner: boolean("is_owner").notNull().default(false),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("participants_token_key").on(t.token),
    index("participants_session_idx").on(t.sessionId),
  ],
);

/** -1 frown · 0 neutral · 1 smile · 2 excited */
export const RATING_FROWN = -1;
export const RATING_NEUTRAL = 0;
export const RATING_SMILE = 1;
export const RATING_EXCITED = 2;

export const ratings = pgTable(
  "ratings",
  {
    participantId: uuid("participant_id")
      .notNull()
      .references(() => participants.id, { onDelete: "cascade" }),
    titleId: integer("title_id")
      .notNull()
      .references(() => titles.id, { onDelete: "cascade" }),
    score: smallint("score").notNull(),
    /**
     * "We've watched what's out; put this back in front of us when there's
     * more." Only meaningful for returning series.
     */
    revisit: boolean("revisit").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.participantId, t.titleId] }),
    index("ratings_title_idx").on(t.titleId),
    // Orders the catch-up deck by when the other person rated each title.
    index("ratings_participant_created_idx").on(t.participantId, t.createdAt),
    check("ratings_score_range", sql`${t.score} between -1 and 2`),
  ],
);

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export const titlesRelations = relations(titles, ({ many }) => ({
  genres: many(titleGenres),
  providers: many(titleProviders),
  ratings: many(ratings),
}));

export const genresRelations = relations(genres, ({ many }) => ({
  titles: many(titleGenres),
}));

export const titleGenresRelations = relations(titleGenres, ({ one }) => ({
  title: one(titles, {
    fields: [titleGenres.titleId],
    references: [titles.id],
  }),
  genre: one(genres, {
    fields: [titleGenres.genreId],
    references: [genres.id],
  }),
}));

export const providersRelations = relations(providers, ({ many }) => ({
  titles: many(titleProviders),
}));

export const titleProvidersRelations = relations(titleProviders, ({ one }) => ({
  title: one(titles, {
    fields: [titleProviders.titleId],
    references: [titles.id],
  }),
  provider: one(providers, {
    fields: [titleProviders.providerId],
    references: [providers.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ many }) => ({
  participants: many(participants),
}));

export const participantsRelations = relations(
  participants,
  ({ one, many }) => ({
    session: one(sessions, {
      fields: [participants.sessionId],
      references: [sessions.id],
    }),
    ratings: many(ratings),
  }),
);

export const ratingsRelations = relations(ratings, ({ one }) => ({
  participant: one(participants, {
    fields: [ratings.participantId],
    references: [participants.id],
  }),
  title: one(titles, {
    fields: [ratings.titleId],
    references: [titles.id],
  }),
}));

export type Title = typeof titles.$inferSelect;
export type NewTitle = typeof titles.$inferInsert;
export type Provider = typeof providers.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Participant = typeof participants.$inferSelect;
export type Rating = typeof ratings.$inferSelect;
