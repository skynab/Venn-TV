import Link from "next/link";

import { FilterPanel } from "@/components/FilterPanel";
import { Pagination } from "@/components/Pagination";
import { TitleCard } from "@/components/TitleCard";
import { getDb } from "@/db";
import {
  browseTitles,
  getFilterOptions,
  getServicesForTitles,
} from "@/lib/browse";
import {
  PAGE_SIZE,
  parseFilters,
  parsePage,
  parseSort,
  type ParamRecord,
} from "@/lib/search-params";

export const dynamic = "force-dynamic";

export default async function BrowsePage({
  searchParams,
}: {
  searchParams: Promise<ParamRecord>;
}) {
  const params = await searchParams;
  const filters = parseFilters(params);
  const sort = parseSort(params);
  const page = parsePage(params);

  const db = await getDb();
  const [{ items, total }, options] = await Promise.all([
    browseTitles(db, {
      filters,
      sort,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),
    getFilterOptions(db),
  ]);

  const services = await getServicesForTitles(
    db,
    items.map((i) => i.id),
  );

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-8 lg:px-8">
      <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white">
            Browse
          </h1>
          <p className="mt-1 text-sm text-white/50">
            {total.toLocaleString()} title{total === 1 ? "" : "s"} streaming now
          </p>
        </div>
        <Link
          href="/session/new"
          className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-white/90"
        >
          Start matching →
        </Link>
      </header>

      <div className="grid gap-10 lg:grid-cols-[240px_1fr]">
        <FilterPanel services={options.services} genres={options.genres} />

        <main>
          {items.length === 0 ? (
            <EmptyState />
          ) : (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
              {items.map((title) => (
                <li key={title.id}>
                  <TitleCard
                    title={title}
                    services={services.get(title.id) ?? []}
                  />
                </li>
              ))}
            </ul>
          )}

          <Pagination
            page={page}
            pageCount={pageCount}
            params={params}
            basePath="/"
          />
        </main>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-white/15 px-6 py-20 text-center">
      <p className="text-white/70">Nothing matches those filters.</p>
      <p className="mt-1 text-sm text-white/40">
        Try clearing a score minimum — titles without that score are hidden
        while one is set.
      </p>
    </div>
  );
}

