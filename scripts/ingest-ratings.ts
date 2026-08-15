import "dotenv/config";

import { ConfigError } from "../src/lib/env";
import { closeDb } from "../src/db";
import { enrichRatings } from "../src/ingest/ratings";

/**
 * Phase B: backfill IMDb and Rotten Tomatoes scores.
 *
 * The default of 950 sits just under OMDb's 1,000/day free allowance. On the
 * paid tier, raise it — the whole catalog then enriches in a single pass.
 *
 *   npm run ingest:ratings -- --max=950
 */
async function main() {
  const maxArg = process.argv
    .slice(2)
    .find((a) => a.startsWith("--max="))
    ?.split("=")[1];
  const max = Number(maxArg ?? 950);

  console.log(`→ Enriching up to ${max} titles from OMDb`);

  const result = await enrichRatings({
    max,
    onProgress: (done, total) =>
      process.stdout.write(`\r  ${done}/${total}`),
  });

  console.log(
    `\n\nAttempted ${result.attempted} · updated ${result.updated} · ` +
      `not in OMDb ${result.notFound}`,
  );

  if (result.quotaExhausted) {
    console.log(
      "\nOMDb daily quota reached — stopped early. Re-run tomorrow to " +
        "continue, or raise the limit on a paid key.",
    );
  }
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
