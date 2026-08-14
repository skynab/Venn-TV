import { and, asc, eq, sql } from "drizzle-orm";

import { getDb } from "@/db";
import { providers, titleProviders, titles } from "@/db/schema";
import { watchRegion } from "@/lib/env";
import { groupKeyForProvider, isTrackedGroup } from "@/lib/provider-groups";
import { fetchTitleWatchProviders, type TmdbMediaType } from "@/lib/tmdb";
import { chunk } from "./catalog";

const OFFER_TYPES = ["flatrate", "free", "ads", "rent", "buy"] as const;

export interface RefreshResult {
  checked: number;
  deactivated: number;
  reactivated: number;
  failed: number;
}

/**
 * Phase C: re-check where each title is streaming.
 *
 * Availability is the field that actually rots — titles leave services weekly —
 * so this runs far more often than a full metadata refresh. Titles are visited
 * least-recently-refreshed first, which naturally rotates the whole catalog.
 */
export async function refreshProviders(opts: {
  max: number;
  region?: string;
  onProgress?: (done: number, total: number) => void;
}): Promise<RefreshResult> {
  const { max, region = watchRegion(), onProgress } = opts;
  const db = await getDb();

  const queue = await db
    .select({
      id: titles.id,
      tmdbId: titles.tmdbId,
      mediaType: titles.mediaType,
      isActive: titles.isActive,
    })
    .from(titles)
    .orderBy(asc(titles.providersUpdatedAt))
    .limit(max);

  const result: RefreshResult = {
    checked: 0,
    deactivated: 0,
    reactivated: 0,
    failed: 0,
  };

  for (const batch of chunk(queue, 25)) {
    const settled = await Promise.allSettled(
      batch.map(async (row) => ({
        row,
        offers: await fetchTitleWatchProviders(
          row.mediaType as TmdbMediaType,
          row.tmdbId,
          region,
        ),
      })),
    );

    for (const outcome of settled) {
      if (outcome.status === "rejected") {
        result.failed++;
        continue;
      }

      const { row, offers } = outcome.value;
      const flat: Array<{
        providerId: number;
        providerName: string;
        logoPath: string | null;
        displayPriority: number | null;
        offerType: (typeof OFFER_TYPES)[number];
      }> = [];

      const seen = new Set<string>();
      for (const offerType of OFFER_TYPES) {
        for (const entry of offers?.[offerType] ?? []) {
          const key = `${entry.provider_id}:${offerType}`;
          if (seen.has(key)) continue;
          seen.add(key);
          flat.push({
            providerId: entry.provider_id,
            providerName: entry.provider_name,
            logoPath: entry.logo_path,
            displayPriority: entry.display_priority,
            offerType,
          });
        }
      }

      // Register providers we have not seen before so the insert below cannot
      // trip the foreign key.
      if (flat.length > 0) {
        await db
          .insert(providers)
          .values(
            [...new Map(flat.map((f) => [f.providerId, f])).values()].map(
              (f) => {
                const groupKey = groupKeyForProvider(f.providerName);
                return {
                  id: f.providerId,
                  name: f.providerName,
                  logoPath: f.logoPath,
                  displayPriority: f.displayPriority,
                  groupKey,
                  isTracked: isTrackedGroup(groupKey),
                };
              },
            ),
          )
          .onConflictDoNothing();
      }

      // Full replacement, never a merge: a title leaving a service shows up as
      // an absent row, so merging would keep stale services forever.
      await db
        .delete(titleProviders)
        .where(
          and(
            eq(titleProviders.titleId, row.id),
            eq(titleProviders.region, region),
          ),
        );

      if (flat.length > 0) {
        await db
          .insert(titleProviders)
          .values(
            flat.map((f) => ({
              titleId: row.id,
              providerId: f.providerId,
              region,
              offerType: f.offerType,
            })),
          )
          .onConflictDoNothing();
      }

      // A title with no subscription offer anywhere is no longer something the
      // pair can watch tonight, so drop it out of browse without deleting the
      // ratings people already gave it.
      const hasSubscription = flat.some(
        (f) =>
          f.offerType === "flatrate" ||
          f.offerType === "free" ||
          f.offerType === "ads",
      );

      if (hasSubscription !== row.isActive) {
        if (hasSubscription) result.reactivated++;
        else result.deactivated++;
      }

      await db
        .update(titles)
        .set({ isActive: hasSubscription, providersUpdatedAt: new Date() })
        .where(eq(titles.id, row.id));

      result.checked++;
      onProgress?.(result.checked, queue.length);
    }
  }

  return result;
}

/** Titles that no service carries any more, for reporting. */
export async function countInactive(): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(titles)
    .where(eq(titles.isActive, false));
  return row?.count ?? 0;
}
