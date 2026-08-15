import "dotenv/config";

import { ConfigError } from "../src/lib/env";
import { closeDb } from "../src/db";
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
