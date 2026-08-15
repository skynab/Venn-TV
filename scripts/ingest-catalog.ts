import "dotenv/config";
import pLimit from "p-limit";

import { ConfigError } from "../src/lib/env";
import { closeDb } from "../src/db";

import {
  chunk,
  collectTargetTitles,
  persistTitles,
  resolveTitle,
  syncGenres,
  syncProviders,
  type TitleRef,
} from "../src/ingest/catalog";

/**
 * Phase A of the ingest: build the curated catalog of titles currently
 * streaming on the tracked services.
 *
 * Safe to re-run — every write is an upsert keyed on (tmdb_id, media_type),
 * and provider links are replaced wholesale rather than merged.
 *
 *   npm run ingest:catalog -- --pages=15
 */

interface Args {
  pagesPerService: number;
  concurrency: number;
  limit: number | null;
}

function parseArgs(argv: string[]): Args {
  const get = (name: string) =>
    argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];

  return {
    pagesPerService: Number(get("pages") ?? 15),
    concurrency: Number(get("concurrency") ?? 8),
    limit: get("limit") ? Number(get("limit")) : null,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const startedAt = Date.now();

  console.log("→ Syncing providers and genres");
  const [providerCount, genreCount] = await Promise.all([
    syncProviders(),
    syncGenres(),
  ]);
  console.log(`  ${providerCount} providers, ${genreCount} genres`);

  console.log(
    `\n→ Discovering titles (${args.pagesPerService} pages per service)`,
  );
  let refs = await collectTargetTitles({
    pagesPerService: args.pagesPerService,
    onProgress: (msg) => console.log(msg),
  });

  if (args.limit !== null) {
    refs = refs.slice(0, args.limit);
    console.log(`  (limited to ${refs.length} titles)`);
  }

  console.log(`\n→ Fetching details for ${refs.length} titles`);
  const limit = pLimit(args.concurrency);
  let done = 0;
  let failed = 0;

  // Resolve concurrently but persist in batches: the TMDB client is throttled
  // globally, so concurrency here only hides network latency.
  for (const batch of chunk(refs, 100)) {
    const settled = await Promise.allSettled(
      batch.map((ref: TitleRef) => limit(() => resolveTitle(ref))),
    );

    const resolved = [];
    for (const [i, outcome] of settled.entries()) {
      if (outcome.status === "fulfilled") {
        resolved.push(outcome.value);
      } else {
        failed++;
        console.warn(
          `  ! ${batch[i].mediaType}/${batch[i].tmdbId}: ${outcome.reason}`,
        );
      }
    }

    await persistTitles(resolved);
    done += resolved.length;
    process.stdout.write(`\r  ${done}/${refs.length} persisted`);
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(0);
  console.log(`\n\nDone in ${elapsed}s — ${done} titles, ${failed} failed.`);
}

main()
  .catch((err) => {
    // A missing credential is a setup problem; printing the stack buries the
    // one line that says what to do about it.
    if (err instanceof ConfigError) {
      console.error(`\n${err.message}`);
    } else {
      console.error(err);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    // PGlite holds the event loop open, so the connection must be closed or
    // the script never exits. But its WASM runtime resets process.exitCode on
    // close, which would silently turn a failed check into a green CI run —
    // so capture the intended code and restore it afterwards.
    const code = process.exitCode ?? 0;
    await closeDb();
    process.exitCode = code;
  });
