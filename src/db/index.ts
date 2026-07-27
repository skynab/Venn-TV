import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import { databaseUrl } from "@/lib/env";
import * as schema from "./schema";

/**
 * Shared Drizzle client over Neon's HTTP driver — one round trip per query,
 * no connection pool to manage, which is what serverless request handlers
 * want. The ingest scripts use the same client and batch their writes.
 */
let client: ReturnType<typeof drizzle<typeof schema>> | undefined;

export function getDb() {
  if (!client) {
    client = drizzle(neon(databaseUrl()), { schema });
  }
  return client;
}

export { schema };
export type Db = ReturnType<typeof getDb>;
