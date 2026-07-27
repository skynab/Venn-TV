import "dotenv/config";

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

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
