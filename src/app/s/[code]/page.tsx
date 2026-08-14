import Link from "next/link";
import { notFound } from "next/navigation";

import { FilterPanel } from "@/components/FilterPanel";
import { JoinForm } from "@/components/JoinForm";
import { Pagination } from "@/components/Pagination";
import { RatingControl } from "@/components/RatingControl";
import { SessionBar } from "@/components/SessionBar";
import { TitleCard } from "@/components/TitleCard";
import { getDb } from "@/db";
import {
  browseTitles,
  getFilterOptions,
  getServicesForTitles,
  getTitlesByIds,
  type BrowseTitle,
} from "@/lib/browse";
import { getCatchUpDeck, getMatches } from "@/lib/matching";
import {
  getOwnRatings,
  getParticipantByToken,
  getSessionByCode,
  listParticipants,
} from "@/lib/session";
import { readParticipantToken } from "@/lib/session-cookie";
import {
  PAGE_SIZE,
  parseFilters,
  parsePage,
  parseSort,
  type ParamRecord,
} from "@/lib/search-params";

export const dynamic = "force-dynamic";

export default async function SessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<ParamRecord>;
}) {
  const { code } = await params;
  const query = await searchParams;

  const db = await getDb();
  const session = await getSessionByCode(db, code);
  if (!session) notFound();

  const token = await readParticipantToken(session.code);
  const me = await getParticipantByToken(db, session.id, token);

  // Someone opened the invite link without a token yet — they need to opt in
  // before we mint a participant, so a link preview crawler cannot add people.
  if (!me) return <JoinPrompt code={session.code} />;

  const [people, ownRatings, deckIds, matches, options] = await Promise.all([
    listParticipants(db, session.id),
    getOwnRatings(db, me.id),
    getCatchUpDeck(db, session.id, me.id),
    getMatches(db, session.id, { limit: 500 }),
    getFilterOptions(db),
  ]);

  const mode =
    query.mode === "mine"
      ? "mine"
      : query.mode === "browse" || deckIds.length === 0
        ? "browse"
        : "deck";

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-8 lg:px-8">
      <SessionBar
        code={session.code}
        people={people}
        youId={me.id}
        matchCount={matches.length}
      />

      {mode === "mine" ? (
        <YourRatings code={session.code} ownRatings={ownRatings} />
      ) : mode === "deck" ? (
        <CatchUpDeck
          code={session.code}
          deckIds={deckIds}
          ownRatings={ownRatings}
        />
      ) : (
        <BrowseAndRate
          code={session.code}
          query={query}
          ownRatings={ownRatings}
          options={options}
          pendingDeckCount={deckIds.length}
        />
      )}
    </div>
  );
}

function JoinPrompt({ code }: { code: string }) {
  return (
    <div className="mx-auto w-full max-w-md px-5 py-20 text-center">
      <h1 className="text-2xl font-bold">Join this session?</h1>
      <p className="mt-2 text-sm text-white/50">
        You&apos;ll rate the same titles your friend did, then Venn-TV ranks
        what you both want to watch.
      </p>
      <div className="mt-8">
        <JoinForm presetCode={code} submitLabel="Join as a second person" />
      </div>
      <p className="mt-4 font-mono text-xs text-white/30">{code}</p>
    </div>
  );
}

async function CatchUpDeck({
  code,
  deckIds,
  ownRatings,
}: {
  code: string;
  deckIds: number[];
  ownRatings: Map<number, { score: number; revisit: boolean }>;
}) {
  const db = await getDb();
  const titles = await getTitlesByIds(db, deckIds);
  const services = await getServicesForTitles(
    db,
    titles.map((t) => t.id),
  );

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Catch up</h1>
          <p className="mt-1 text-sm text-white/50">
            {deckIds.length} title{deckIds.length === 1 ? "" : "s"} your friend
            rated. Rate these first so there&apos;s something to compare.
          </p>
        </div>
        <Link
          href={`/s/${code}?mode=browse`}
          className="text-sm text-white/50 underline underline-offset-4 hover:text-white"
        >
          Skip to browsing →
        </Link>
      </header>

      <TitleGrid
        code={code}
        titles={titles}
        services={services}
        ownRatings={ownRatings}
      />
    </section>
  );
}

/** Highest enthusiasm first — the order you'd want when reconsidering. */
const SCORE_GROUPS = [
  { score: 2, label: "Very keen", emoji: "🤩" },
  { score: 1, label: "Sounds good", emoji: "🙂" },
  { score: 0, label: "Neutral", emoji: "😐" },
  { score: -1, label: "No thanks", emoji: "🙁" },
] as const;

/**
 * Everything you've rated, grouped by reaction and still editable.
 *
 * Without this, changing your mind about a title means finding its card again
 * in a catalog of thousands — and there is no way at all to review what you
 * already said.
 */
async function YourRatings({
  code,
  ownRatings,
}: {
  code: string;
  ownRatings: Map<number, { score: number; revisit: boolean }>;
}) {
  const db = await getDb();

  const entries = [...ownRatings.entries()];
  // getTitlesByIds preserves input order, so sorting the ids here is what
  // gives each group its contents without a second pass.
  const orderedIds = entries
    .sort((a, b) => b[1].score - a[1].score)
    .map(([titleId]) => titleId);

  const titles = await getTitlesByIds(db, orderedIds);
  const services = await getServicesForTitles(
    db,
    titles.map((t) => t.id),
  );

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Your ratings</h1>
          <p className="mt-1 text-sm text-white/50">
            {titles.length} rated · change any of them and the matches update.
          </p>
        </div>
        <Link
          href={`/s/${code}?mode=browse`}
          className="text-sm text-white/50 underline underline-offset-4 hover:text-white"
        >
          Back to rating →
        </Link>
      </header>

      {titles.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/15 px-6 py-20 text-center text-white/50">
          You haven&apos;t rated anything yet.
        </p>
      ) : (
        <div className="space-y-10">
          {SCORE_GROUPS.map((group) => {
            const inGroup = titles.filter(
              (t) => ownRatings.get(t.id)?.score === group.score,
            );
            if (inGroup.length === 0) return null;

            return (
              <div key={group.score}>
                <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white/70">
                  <span aria-hidden>{group.emoji}</span>
                  {group.label}
                  <span className="text-white/35">{inGroup.length}</span>
                </h2>
                <TitleGrid
                  code={code}
                  titles={inGroup}
                  services={services}
                  ownRatings={ownRatings}
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

async function BrowseAndRate({
  code,
  query,
  ownRatings,
  options,
  pendingDeckCount,
}: {
  code: string;
  query: ParamRecord;
  ownRatings: Map<number, { score: number; revisit: boolean }>;
  options: Awaited<ReturnType<typeof getFilterOptions>>;
  pendingDeckCount: number;
}) {
  const db = await getDb();
  const filters = parseFilters(query);
  const sort = parseSort(query);
  const page = parsePage(query);

  const { items, total } = await browseTitles(db, {
    filters,
    sort,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const services = await getServicesForTitles(
    db,
    items.map((i) => i.id),
  );

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section>
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Rate anything</h1>
        <p className="mt-1 text-sm text-white/50">
          {total.toLocaleString()} title{total === 1 ? "" : "s"} · whatever you
          rate here gets queued up for your friend too.
        </p>
        {pendingDeckCount > 0 && (
          <Link
            href={`/s/${code}`}
            className="mt-2 inline-block text-sm text-emerald-400 underline underline-offset-4"
          >
            ← {pendingDeckCount} still to catch up on
          </Link>
        )}
      </header>

      <div className="grid gap-10 lg:grid-cols-[240px_1fr]">
        <FilterPanel services={options.services} genres={options.genres} />
        <div>
          {items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/15 px-6 py-20 text-center text-white/50">
              Nothing matches those filters.
            </p>
          ) : (
            <TitleGrid
              code={code}
              titles={items}
              services={services}
              ownRatings={ownRatings}
            />
          )}

          <Pagination
            page={page}
            pageCount={pageCount}
            params={{ ...query, mode: "browse" }}
            basePath={`/s/${code}`}
          />
        </div>
      </div>
    </section>
  );
}

function TitleGrid({
  code,
  titles,
  services,
  ownRatings,
}: {
  code: string;
  titles: BrowseTitle[];
  services: Map<number, string[]>;
  ownRatings: Map<number, { score: number; revisit: boolean }>;
}) {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
      {titles.map((title) => {
        const own = ownRatings.get(title.id);
        return (
          <li key={title.id}>
            <TitleCard
              title={title}
              services={services.get(title.id) ?? []}
              action={
                <RatingControl
                  code={code}
                  titleId={title.id}
                  score={own?.score}
                  revisit={own?.revisit ?? false}
                  canRevisit={title.seriesStatus === "Returning Series"}
                />
              }
            />
          </li>
        );
      })}
    </ul>
  );
}
