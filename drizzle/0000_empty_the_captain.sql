CREATE TYPE "public"."media_type" AS ENUM('movie', 'tv');--> statement-breakpoint
CREATE TYPE "public"."offer_type" AS ENUM('flatrate', 'free', 'ads', 'rent', 'buy');--> statement-breakpoint
CREATE TABLE "genres" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"token" uuid DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text,
	"is_owner" boolean DEFAULT false NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "participants_token_key" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "providers" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"logo_path" text,
	"display_priority" integer,
	"group_key" text NOT NULL,
	"is_tracked" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ratings" (
	"participant_id" uuid NOT NULL,
	"title_id" integer NOT NULL,
	"score" smallint NOT NULL,
	"revisit" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ratings_participant_id_title_id_pk" PRIMARY KEY("participant_id","title_id"),
	CONSTRAINT "ratings_score_range" CHECK ("ratings"."score" between -1 and 2)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_code_key" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "title_genres" (
	"title_id" integer NOT NULL,
	"genre_id" integer NOT NULL,
	CONSTRAINT "title_genres_title_id_genre_id_pk" PRIMARY KEY("title_id","genre_id")
);
--> statement-breakpoint
CREATE TABLE "title_providers" (
	"title_id" integer NOT NULL,
	"provider_id" integer NOT NULL,
	"region" text NOT NULL,
	"offer_type" "offer_type" NOT NULL,
	CONSTRAINT "title_providers_title_id_provider_id_region_offer_type_pk" PRIMARY KEY("title_id","provider_id","region","offer_type")
);
--> statement-breakpoint
CREATE TABLE "titles" (
	"id" serial PRIMARY KEY NOT NULL,
	"tmdb_id" integer NOT NULL,
	"media_type" "media_type" NOT NULL,
	"imdb_id" text,
	"title" text NOT NULL,
	"original_title" text,
	"overview" text,
	"poster_path" text,
	"backdrop_path" text,
	"release_year" integer,
	"tmdb_rating" real,
	"tmdb_vote_count" integer,
	"imdb_rating" real,
	"imdb_votes" integer,
	"rt_score" smallint,
	"metacritic" smallint,
	"runtime_minutes" integer,
	"number_of_seasons" integer,
	"number_of_episodes" integer,
	"avg_episode_runtime" integer,
	"total_runtime_minutes" integer,
	"series_status" text,
	"popularity" double precision,
	"is_active" boolean DEFAULT true NOT NULL,
	"metadata_updated_at" timestamp with time zone,
	"providers_updated_at" timestamp with time zone,
	"ratings_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "titles_tmdb_id_media_type_key" UNIQUE("tmdb_id","media_type")
);
--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_genres" ADD CONSTRAINT "title_genres_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_genres" ADD CONSTRAINT "title_genres_genre_id_genres_id_fk" FOREIGN KEY ("genre_id") REFERENCES "public"."genres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_providers" ADD CONSTRAINT "title_providers_title_id_titles_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."titles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_providers" ADD CONSTRAINT "title_providers_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "participants_session_idx" ON "participants" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "providers_group_key_idx" ON "providers" USING btree ("group_key");--> statement-breakpoint
CREATE INDEX "ratings_title_idx" ON "ratings" USING btree ("title_id");--> statement-breakpoint
CREATE INDEX "ratings_participant_created_idx" ON "ratings" USING btree ("participant_id","created_at");--> statement-breakpoint
CREATE INDEX "title_genres_genre_idx" ON "title_genres" USING btree ("genre_id");--> statement-breakpoint
CREATE INDEX "title_providers_lookup_idx" ON "title_providers" USING btree ("provider_id","region","offer_type");--> statement-breakpoint
CREATE INDEX "titles_imdb_id_idx" ON "titles" USING btree ("imdb_id");--> statement-breakpoint
CREATE INDEX "titles_popularity_idx" ON "titles" USING btree ("popularity");--> statement-breakpoint
CREATE INDEX "titles_rt_score_idx" ON "titles" USING btree ("rt_score");--> statement-breakpoint
CREATE INDEX "titles_imdb_rating_idx" ON "titles" USING btree ("imdb_rating");--> statement-breakpoint
CREATE INDEX "titles_tmdb_rating_idx" ON "titles" USING btree ("tmdb_rating");--> statement-breakpoint
CREATE INDEX "titles_total_runtime_idx" ON "titles" USING btree ("total_runtime_minutes");--> statement-breakpoint
CREATE INDEX "titles_seasons_idx" ON "titles" USING btree ("number_of_seasons");--> statement-breakpoint
CREATE INDEX "titles_release_year_idx" ON "titles" USING btree ("release_year");--> statement-breakpoint
CREATE INDEX "titles_active_media_type_idx" ON "titles" USING btree ("is_active","media_type");--> statement-breakpoint
CREATE INDEX "titles_ratings_backfill_idx" ON "titles" USING btree ("ratings_updated_at","popularity");--> statement-breakpoint
CREATE INDEX "titles_providers_refresh_idx" ON "titles" USING btree ("providers_updated_at");