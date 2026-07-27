import "dotenv/config";

import { countInactive, refreshProviders } from "../src/ingest/refresh";

/**
 * Phase C: re-check streaming availability, least-recently-refreshed first.
 *
 * Intended to run nightly. Sizing `--max` to roughly (catalog size / 7) rotates
 * the whole catalog weekly while keeping each run short.
 *
 *   npm run refresh:providers -- --max=1000
 */
async function main() {
  const maxArg = process.argv
    .slice(2)
    .find((a) => a.startsWith("--max="))
    ?.split("=")[1];
  const max = Number(maxArg ?? 1000);

  console.log(`→ Refreshing availability for up to ${max} titles`);

  const result = await refreshProviders({
    max,
    onProgress: (done, total) =>
      process.stdout.write(`\r  ${done}/${total}`),
  });

  console.log(
    `\n\nChecked ${result.checked} · newly unavailable ${result.deactivated} · ` +
      `back on a service ${result.reactivated} · failed ${result.failed}`,
  );
  console.log(`Inactive titles in catalog: ${await countInactive()}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
