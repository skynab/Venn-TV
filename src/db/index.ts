import { databaseUrl } from "@/lib/env";
import type { AnyDb } from "@/lib/matching";
import * as schema from "./schema";

/**
 * Two drivers, chosen by connection string:
 *
 *   postgres://…   Neon over HTTP — one round trip per query, no pool to
 *                  manage, which is what serverless request handlers want.
 *   pglite://path  Postgres compiled to WASM, running in-process against a
 *                  local directory. Lets the whole app run with no database
 *                  server and no credentials, which is how the dev seed works.
 *
 * Both are loaded dynamically so a production build never pulls in PGlite.
 */
/*
 * The client is cached on globalThis, not in a module-level variable.
 *
 * Next gives route handlers and RSC pages separate server bundles, so a
 * module-level singleton is instantiated once per bundle. With Neon that is
 * merely wasteful, but PGlite allows exactly one instance per data directory —
 * a second one aborts its WASM runtime with `RuntimeError: Aborted()`, taking
 * down every query in the process, including the page that was working a
 * moment earlier. HMR has the same effect, re-running this module on each edit.
 *
 * globalThis is shared across bundles and survives HMR, so there is exactly
 * one connection per process.
 */
const GLOBAL_KEY = Symbol.for("venn-tv.db");

interface DbGlobal {
  clientPromise?: Promise<AnyDb>;
  closable?: { close: () => Promise<void> };
}

const store: DbGlobal = ((globalThis as Record<symbol, unknown>)[GLOBAL_KEY] ??=
  {}) as DbGlobal;

export function getDb(): Promise<AnyDb> {
  store.clientPromise ??= createClient();
  return store.clientPromise;
}

/**
 * Releases the underlying connection. Only meaningful for PGlite, which holds
 * the Node event loop open — a CLI script that skips this exits only when its
 * job timeout kills it. Neon's HTTP driver is stateless and needs no cleanup.
 */
export async function closeDb(): Promise<void> {
  if (store.closable) {
    await store.closable.close();
    store.closable = undefined;
  }
  store.clientPromise = undefined;
}

async function createClient(): Promise<AnyDb> {
  const url = databaseUrl();

  // The NODE_ENV guard is load-bearing beyond safety: Next inlines it, so a
  // production build eliminates this branch entirely. Left ungated, the
  // filesystem access inside PGlite drags the whole project into the traced
  // deployment bundle.
  if (process.env.NODE_ENV !== "production" && url.startsWith("pglite://")) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");

    // Directory creation belongs to `npm run seed:dev`, which is the only
    // thing that should ever be creating a database.
    const dataDir = url.slice("pglite://".length) || ".pglite/venn";
    const pglite = new PGlite(dataDir);
    store.closable = pglite;
    return drizzle(pglite, { schema }) as unknown as AnyDb;
  }

  const { neon } = await import("@neondatabase/serverless");
  const { drizzle } = await import("drizzle-orm/neon-http");
  return drizzle(neon(url), { schema }) as unknown as AnyDb;
}

export function isPglite(): boolean {
  return databaseUrl().startsWith("pglite://");
}

export { schema };
export type { AnyDb };
