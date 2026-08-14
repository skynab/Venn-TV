import "dotenv/config";
import { mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";

import { PROVIDER_GROUPS } from "../src/lib/provider-groups";

/**
 * Populates a local PGlite database with fixture data so the app is runnable
 * without a TMDB token, an OMDb key, or a Postgres server.
 *
 * This is development scaffolding — the real catalog comes from
 * `npm run ingest:catalog`. Titles here are real, but the availability is
 * invented and will not match what is actually streaming today.
 *
 *   DATABASE_URL="pglite://.pglite/venn" npm run seed:dev
 */

const GENRES: Array<[number, string]> = [
  [28, "Action"],
  [12, "Adventure"],
  [16, "Animation"],
  [35, "Comedy"],
  [80, "Crime"],
  [18, "Drama"],
  [14, "Fantasy"],
  [27, "Horror"],
  [9648, "Mystery"],
  [878, "Science Fiction"],
  [53, "Thriller"],
  [10765, "Sci-Fi & Fantasy"],
];

interface Fixture {
  title: string;
  mediaType: "movie" | "tv";
  year: number;
  overview: string;
  rt: number | null;
  imdb: number | null;
  tmdb: number;
  popularity: number;
  genres: number[];
  services: string[];
  /** Movies: runtime. Series: total across all episodes. */
  totalRuntime: number;
  seasons?: number;
  episodes?: number;
  status?: string;
}

const FIXTURES: Fixture[] = [
  {
    title: "The Bear",
    mediaType: "tv",
    year: 2022,
    overview:
      "A young chef from the fine dining world returns to Chicago to run his family's sandwich shop.",
    rt: 99,
    imdb: 8.6,
    tmdb: 8.4,
    popularity: 210,
    genres: [18, 35],
    services: ["hulu"],
    totalRuntime: 1120,
    seasons: 4,
    episodes: 38,
    status: "Returning Series",
  },
  {
    title: "Severance",
    mediaType: "tv",
    year: 2022,
    overview:
      "Employees undergo a procedure that surgically divides their memories between work and personal life.",
    rt: 97,
    imdb: 8.7,
    tmdb: 8.5,
    popularity: 340,
    genres: [18, 9648, 10765],
    services: ["apple-tv-plus"],
    totalRuntime: 1140,
    seasons: 2,
    episodes: 19,
    status: "Returning Series",
  },
  {
    title: "Andor",
    mediaType: "tv",
    year: 2022,
    overview:
      "The birth of a rebellion, told through the eyes of a reluctant thief turned revolutionary.",
    rt: 96,
    imdb: 8.4,
    tmdb: 8.2,
    popularity: 280,
    genres: [10765, 18],
    services: ["disney-plus"],
    totalRuntime: 1128,
    seasons: 2,
    episodes: 24,
    status: "Ended",
  },
  {
    title: "The Last of Us",
    mediaType: "tv",
    year: 2023,
    overview:
      "A smuggler escorts a teenage girl across a post-apocalyptic America twenty years after a fungal pandemic.",
    rt: 92,
    imdb: 8.7,
    tmdb: 8.6,
    popularity: 390,
    genres: [18, 10765],
    services: ["max"],
    totalRuntime: 1080,
    seasons: 2,
    episodes: 16,
    status: "Returning Series",
  },
  {
    title: "Stranger Things",
    mediaType: "tv",
    year: 2016,
    overview:
      "A small town uncovers a supernatural mystery involving secret experiments and a missing boy.",
    rt: 91,
    imdb: 8.6,
    tmdb: 8.6,
    popularity: 420,
    genres: [18, 14, 9648],
    services: ["netflix"],
    totalRuntime: 2790,
    seasons: 5,
    episodes: 42,
    status: "Ended",
  },
  {
    title: "Poker Face",
    mediaType: "tv",
    year: 2023,
    overview:
      "A woman with an infallible knack for detecting lies hits the road, solving a murder in every town.",
    rt: 98,
    imdb: 8.0,
    tmdb: 7.4,
    popularity: 130,
    genres: [80, 9648, 35],
    services: ["peacock"],
    totalRuntime: 1200,
    seasons: 2,
    episodes: 22,
    status: "Returning Series",
  },
  {
    title: "Fallout",
    mediaType: "tv",
    year: 2024,
    overview:
      "Two hundred years after the apocalypse, a vault dweller ventures onto the surface to find her father.",
    rt: 93,
    imdb: 8.4,
    tmdb: 8.2,
    popularity: 300,
    genres: [10765, 28, 12],
    services: ["prime-video"],
    totalRuntime: 960,
    seasons: 2,
    episodes: 16,
    status: "Returning Series",
  },
  {
    title: "Yellowjackets",
    mediaType: "tv",
    year: 2021,
    overview:
      "A high school soccer team survives a plane crash in the wilderness, and the aftermath decades later.",
    rt: 87,
    imdb: 7.8,
    tmdb: 7.9,
    popularity: 145,
    genres: [18, 9648, 27],
    services: ["paramount-plus", "showtime"],
    totalRuntime: 1710,
    seasons: 3,
    episodes: 28,
    status: "Returning Series",
  },
  {
    title: "Breaking Bad",
    mediaType: "tv",
    year: 2008,
    overview:
      "A high school chemistry teacher diagnosed with cancer turns to manufacturing methamphetamine.",
    rt: 96,
    imdb: 9.5,
    tmdb: 8.9,
    popularity: 380,
    genres: [18, 80],
    services: ["netflix"],
    totalRuntime: 3050,
    seasons: 5,
    episodes: 62,
    status: "Ended",
  },
  {
    title: "Reservation Dogs",
    mediaType: "tv",
    year: 2021,
    overview:
      "Four Indigenous teenagers in rural Oklahoma steal and save to make it to California.",
    rt: 98,
    imdb: 8.1,
    tmdb: 7.8,
    popularity: 95,
    genres: [35, 18],
    services: ["hulu"],
    totalRuntime: 870,
    seasons: 3,
    episodes: 28,
    status: "Ended",
  },
  {
    title: "Everything Everywhere All at Once",
    mediaType: "movie",
    year: 2022,
    overview:
      "A laundromat owner is swept into an adventure across parallel universes to save existence itself.",
    rt: 93,
    imdb: 7.8,
    tmdb: 7.8,
    popularity: 260,
    genres: [28, 12, 878],
    services: ["max"],
    totalRuntime: 139,
  },
  {
    title: "Dune: Part Two",
    mediaType: "movie",
    year: 2024,
    overview:
      "Paul Atreides unites with the Fremen to wage war against the conspirators who destroyed his family.",
    rt: 92,
    imdb: 8.5,
    tmdb: 8.2,
    popularity: 410,
    genres: [878, 12],
    services: ["max"],
    totalRuntime: 167,
  },
  {
    title: "Past Lives",
    mediaType: "movie",
    year: 2023,
    overview:
      "Two childhood friends reunite in New York two decades after being separated in Korea.",
    rt: 95,
    imdb: 7.8,
    tmdb: 7.7,
    popularity: 120,
    genres: [18],
    services: ["paramount-plus"],
    totalRuntime: 105,
  },
  {
    title: "The Menu",
    mediaType: "movie",
    year: 2022,
    overview:
      "A couple travels to a remote island for an exclusive tasting menu with shocking surprises.",
    rt: 88,
    imdb: 7.2,
    tmdb: 7.2,
    popularity: 175,
    genres: [27, 35, 53],
    services: ["hulu"],
    totalRuntime: 107,
  },
  {
    title: "Knives Out",
    mediaType: "movie",
    year: 2019,
    overview:
      "A detective investigates the death of a patriarch of an eccentric, combative family.",
    rt: 97,
    imdb: 7.9,
    tmdb: 7.9,
    popularity: 230,
    genres: [80, 35, 9648],
    services: ["prime-video"],
    totalRuntime: 130,
  },
  {
    title: "Spider-Man: Into the Spider-Verse",
    mediaType: "movie",
    year: 2018,
    overview:
      "Teen Miles Morales becomes Spider-Man and joins others from parallel dimensions to save the multiverse.",
    rt: 97,
    imdb: 8.4,
    tmdb: 8.4,
    popularity: 320,
    genres: [16, 28, 12],
    services: ["netflix", "disney-plus"],
    totalRuntime: 117,
  },
  {
    title: "Nope",
    mediaType: "movie",
    year: 2022,
    overview:
      "Siblings running a horse ranch discover something sinister in the skies above their land.",
    rt: 83,
    imdb: 6.8,
    tmdb: 6.9,
    popularity: 150,
    genres: [27, 878, 53],
    services: ["peacock"],
    totalRuntime: 130,
  },
  {
    title: "Prey",
    mediaType: "movie",
    year: 2022,
    overview:
      "A skilled Comanche warrior protects her tribe from a highly evolved alien predator.",
    rt: 94,
    imdb: 7.1,
    tmdb: 7.5,
    popularity: 190,
    genres: [28, 878, 53],
    services: ["hulu"],
    totalRuntime: 100,
  },
  {
    title: "The Northman",
    mediaType: "movie",
    year: 2022,
    overview:
      "A Viking prince sets out to avenge his murdered father in a brutal quest across the north.",
    rt: 89,
    imdb: 7.0,
    tmdb: 7.0,
    popularity: 110,
    genres: [28, 18, 14],
    services: ["prime-video"],
    totalRuntime: 137,
  },
  {
    title: "Talk to Me",
    mediaType: "movie",
    year: 2023,
    overview:
      "Friends conjure spirits with an embalmed hand, until one of them goes too far.",
    rt: 94,
    imdb: 7.1,
    tmdb: 7.1,
    popularity: 140,
    genres: [27, 53],
    services: ["max"],
    totalRuntime: 95,
  },
  {
    title: "RRR",
    mediaType: "movie",
    year: 2022,
    overview:
      "Two revolutionaries fight British colonial rule in a sweeping epic of friendship and rebellion.",
    rt: 94,
    imdb: 7.8,
    tmdb: 7.8,
    popularity: 200,
    genres: [28, 18],
    services: ["netflix"],
    totalRuntime: 187,
  },
  {
    title: "Tár",
    mediaType: "movie",
    year: 2022,
    overview:
      "A world-renowned conductor's life unravels as accusations mount against her.",
    // Deliberately un-enriched: exercises the null-score paths in browse.
    rt: null,
    imdb: null,
    tmdb: 6.9,
    popularity: 85,
    genres: [18],
    services: ["peacock"],
    totalRuntime: 158,
  },
  {
    title: "Barbarian",
    mediaType: "movie",
    year: 2022,
    overview:
      "A woman arrives at a rental house to find it double-booked, and the basement far worse.",
    rt: null,
    imdb: null,
    tmdb: 7.0,
    popularity: 105,
    genres: [27, 53],
    services: ["hulu"],
    totalRuntime: 102,
  },
  {
    title: "Shogun",
    mediaType: "tv",
    year: 2024,
    overview:
      "An English navigator is shipwrecked in feudal Japan amid a violent struggle for power.",
    rt: 99,
    imdb: 8.6,
    tmdb: 8.5,
    popularity: 355,
    genres: [18, 12],
    services: ["hulu"],
    totalRuntime: 600,
    seasons: 1,
    episodes: 10,
    status: "Returning Series",
  },
  {
    title: "Slow Horses",
    mediaType: "tv",
    year: 2022,
    overview:
      "A dysfunctional team of MI5 rejects navigates the espionage world under a cantankerous boss.",
    rt: 96,
    imdb: 8.3,
    tmdb: 7.9,
    popularity: 160,
    genres: [18, 53],
    services: ["apple-tv-plus"],
    totalRuntime: 1200,
    seasons: 4,
    episodes: 24,
    status: "Returning Series",
  },
  {
    title: "Arcane",
    mediaType: "tv",
    year: 2021,
    overview:
      "Sisters on opposite sides of a widening war between two cities discover what divides them.",
    rt: 100,
    imdb: 9.0,
    tmdb: 8.7,
    popularity: 290,
    genres: [16, 28, 18],
    services: ["netflix"],
    totalRuntime: 828,
    seasons: 2,
    episodes: 18,
    status: "Ended",
  },
  {
    title: "What We Do in the Shadows",
    mediaType: "tv",
    year: 2019,
    overview:
      "Four vampire roommates on Staten Island navigate modern life with catastrophic incompetence.",
    rt: 95,
    imdb: 8.6,
    tmdb: 8.3,
    popularity: 175,
    genres: [35, 14],
    services: ["hulu"],
    totalRuntime: 1320,
    seasons: 6,
    episodes: 60,
    status: "Ended",
  },
  {
    title: "The Boys",
    mediaType: "tv",
    year: 2019,
    overview:
      "Vigilantes take on corrupt superheroes who abuse their powers behind a corporate veneer.",
    rt: 92,
    imdb: 8.7,
    tmdb: 8.4,
    popularity: 365,
    genres: [28, 35, 10765],
    services: ["prime-video"],
    totalRuntime: 2560,
    seasons: 4,
    episodes: 32,
    status: "Returning Series",
  },
  {
    title: "Nobody Wants This",
    mediaType: "tv",
    year: 2024,
    overview:
      "An agnostic podcaster and a rabbi fall for each other despite everything working against it.",
    rt: 96,
    imdb: 7.9,
    tmdb: 8.0,
    popularity: 185,
    genres: [35, 18],
    services: ["netflix"],
    totalRuntime: 300,
    seasons: 2,
    episodes: 20,
    status: "Returning Series",
  },
  {
    title: "Mad Max: Fury Road",
    mediaType: "movie",
    year: 2015,
    overview:
      "In a desert wasteland, a drifter and a rebel commander flee a tyrant across a war-torn highway.",
    rt: 97,
    imdb: 8.1,
    tmdb: 7.6,
    popularity: 245,
    genres: [28, 12, 878],
    services: ["max", "tubi"],
    totalRuntime: 120,
  },
  {
    title: "Parasite",
    mediaType: "movie",
    year: 2019,
    overview:
      "A poor family schemes to become employed by a wealthy household, with unforeseeable consequences.",
    rt: 99,
    imdb: 8.5,
    tmdb: 8.5,
    popularity: 275,
    genres: [18, 53, 35],
    services: ["max"],
    totalRuntime: 132,
  },
  {
    title: "Sinners",
    mediaType: "movie",
    year: 2025,
    overview:
      "Twin brothers return to their hometown to start over, and find an older evil waiting.",
    rt: 97,
    imdb: 7.6,
    tmdb: 7.5,
    popularity: 430,
    genres: [27, 18, 53],
    services: ["max"],
    totalRuntime: 137,
  },

  // Every other fixture scores 83+, which left the "rotten" rendering and the
  // low end of the RT sort completely unexercised. Popular-but-panned is a
  // large slice of any real streaming catalog, so it belongs in the fixtures.
  {
    title: "Rebel Moon: Part One",
    mediaType: "movie",
    year: 2023,
    overview:
      "A peaceful colony on the edge of the galaxy recruits warriors to stand against a tyrannical army.",
    rt: 22,
    imdb: 5.6,
    tmdb: 6.3,
    popularity: 240,
    genres: [878, 28],
    services: ["netflix"],
    totalRuntime: 134,
  },
  {
    title: "Madame Web",
    mediaType: "movie",
    year: 2024,
    overview:
      "A paramedic develops clairvoyant abilities and must protect three young women from a lethal pursuer.",
    rt: 11,
    imdb: 3.8,
    tmdb: 5.6,
    popularity: 190,
    genres: [28, 878],
    services: ["netflix", "prime-video"],
    totalRuntime: 116,
  },
  {
    title: "The Idol",
    mediaType: "tv",
    year: 2023,
    overview:
      "A self-help guru and cult leader becomes entangled with a rising pop star.",
    rt: 19,
    imdb: 4.9,
    tmdb: 5.4,
    popularity: 150,
    genres: [18],
    services: ["max"],
    totalRuntime: 330,
    seasons: 1,
    episodes: 5,
    status: "Canceled",
  },
];

async function main() {
  const url = process.env.DATABASE_URL ?? "pglite://.pglite/venn";
  if (!url.startsWith("pglite://")) {
    console.error(
      "seed:dev only targets a pglite:// database — it would otherwise " +
        "overwrite a real catalog.\n" +
        `Got: ${url}`,
    );
    process.exit(1);
  }

  const dataDir = url.slice("pglite://".length) || ".pglite/venn";
  // PGlite creates its own data directory but not the parents above it.
  await mkdir(path.dirname(path.resolve(dataDir)), { recursive: true });
  const pg = new PGlite(dataDir);

  console.log(`→ Applying migrations to ${dataDir}`);
  const migrationsDir = path.join(process.cwd(), "drizzle");
  const files = (await readdir(migrationsDir))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const text = await readFile(path.join(migrationsDir, file), "utf8");
    for (const statement of text.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (!trimmed) continue;
      try {
        await pg.exec(trimmed);
      } catch (err) {
        // Re-running the seed over an existing database is fine.
        if (!/already exists/i.test(String(err))) throw err;
      }
    }
  }

  console.log("→ Clearing existing fixture data");
  await pg.exec(`
    delete from ratings;
    delete from participants;
    delete from sessions;
    delete from title_genres;
    delete from title_providers;
    delete from titles;
    delete from providers;
    delete from genres;
  `);

  console.log("→ Seeding providers and genres");
  let providerId = 1;
  const providerIdByGroup = new Map<string, number>();
  for (const group of PROVIDER_GROUPS) {
    const id = providerId++;
    providerIdByGroup.set(group.key, id);
    await pg.query(
      `insert into providers (id, name, group_key, is_tracked, display_priority)
       values ($1, $2, $3, $4, $5)`,
      [id, group.label, group.key, group.tracked, id],
    );
  }

  for (const [id, name] of GENRES) {
    await pg.query(`insert into genres (id, name) values ($1, $2)`, [id, name]);
  }

  console.log(`→ Seeding ${FIXTURES.length} titles`);
  let titleId = 1;
  for (const f of FIXTURES) {
    const id = titleId++;
    const avgEpisode =
      f.episodes && f.episodes > 0
        ? Math.round(f.totalRuntime / f.episodes)
        : null;

    await pg.query(
      `insert into titles
        (id, tmdb_id, media_type, imdb_id, title, overview, release_year,
         tmdb_rating, tmdb_vote_count, imdb_rating, rt_score,
         runtime_minutes, number_of_seasons, number_of_episodes,
         avg_episode_runtime, total_runtime_minutes, series_status,
         popularity, is_active, metadata_updated_at, providers_updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,true,now(),now())`,
      [
        id,
        900000 + id,
        f.mediaType,
        `tt${String(9000000 + id)}`,
        f.title,
        f.overview,
        f.year,
        f.tmdb,
        1000,
        f.imdb,
        f.rt,
        f.mediaType === "movie" ? f.totalRuntime : null,
        f.seasons ?? null,
        f.episodes ?? null,
        avgEpisode,
        f.totalRuntime,
        f.status ?? null,
        f.popularity,
      ],
    );

    for (const genreId of f.genres) {
      await pg.query(
        `insert into title_genres (title_id, genre_id) values ($1, $2)
         on conflict do nothing`,
        [id, genreId],
      );
    }

    for (const service of f.services) {
      const pid = providerIdByGroup.get(service);
      if (!pid) {
        console.warn(`  ! unknown service "${service}" on ${f.title}`);
        continue;
      }
      await pg.query(
        `insert into title_providers (title_id, provider_id, region, offer_type)
         values ($1, $2, 'US', 'flatrate') on conflict do nothing`,
        [id, pid],
      );
    }
  }

  // Keep serial sequences ahead of the hardcoded ids.
  await pg.exec(
    `select setval('titles_id_seq', (select max(id) from titles));`,
  );

  const [{ count }] = (
    await pg.query<{ count: number }>(`select count(*)::int as count from titles`)
  ).rows;

  console.log(`\nSeeded ${count} titles into ${dataDir}.`);
  console.log("Run: npm run dev");
  await pg.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
