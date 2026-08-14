import Link from "next/link";
import { notFound } from "next/navigation";

import { getDb } from "@/db";
import { getServicesForTitles } from "@/lib/browse";
import { formatRuntime, formatSeasons, titleHue, tmdbImage } from "@/lib/format";
import { getMatches, type MatchRow } from "@/lib/matching";
import { groupLabel } from "@/lib/provider-groups";
import {
  getParticipantByToken,
  getSessionByCode,
  listParticipants,
} from "@/lib/session";
import { readParticipantToken } from "@/lib/session-cookie";
import Image from "next/image";

export const dynamic = "force-dynamic";

export default async function ResultsPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  const db = await getDb();
  const session = await getSessionByCode(db, code);
  if (!session) notFound();

  const token = await readParticipantToken(session.code);
  const me = await getParticipantByToken(db, session.id, token);

  const [matches, people] = await Promise.all([
    getMatches(db, session.id, { limit: 200 }),
    listParticipants(db, session.id),
  ]);

  const services = await getServicesForTitles(
    db,
    matches.map((m) => m.titleId),
  );

  const everyoneRated = people.every((p) => p.ratingCount > 0);

  // With one participant every title they rated trivially "matches", which
  // would present their own list back to them as if it were an agreement.
  // Until someone else joins there is no overlap to show.
  const showMatches = people.length >= 2 && matches.length > 0;

  return (
    <div className="mx-auto w-full max-w-5xl px-5 py-8 lg:px-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Your matches</h1>
          <p className="mt-1 text-sm text-white/50">
            {showMatches
              ? `${matches.length} title${
                  matches.length === 1 ? "" : "s"
                } nobody vetoed, best first.`
              : "Nothing yet."}
          </p>
        </div>
        <Link
          href={`/s/${session.code}`}
          className="rounded-lg border border-white/20 px-4 py-2 text-sm font-semibold transition hover:bg-white/10"
        >
          ← Keep rating
        </Link>
      </header>

      {!showMatches ? (
        <EmptyResults
          code={session.code}
          people={people}
          everyoneRated={everyoneRated}
          isParticipant={Boolean(me)}
        />
      ) : (
        <ol className="space-y-3">
          {matches.map((match, index) => (
            <li key={match.titleId}>
              <MatchRowCard
                match={match}
                rank={index + 1}
                services={services.get(match.titleId) ?? []}
                participantCount={people.length}
              />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function MatchRowCard({
  match,
  rank,
  services,
  participantCount,
}: {
  match: MatchRow;
  rank: number;
  services: string[];
  participantCount: number;
}) {
  const poster = tmdbImage(match.posterPath, "w185");
  const length =
    match.mediaType === "tv"
      ? formatSeasons(match.numberOfSeasons)
      : formatRuntime(match.totalRuntimeMinutes);

  const maxScore = participantCount * 2;

  return (
    <article className="flex gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 transition hover:border-white/20">
      <span className="w-6 shrink-0 pt-1 text-right font-mono text-sm text-white/30">
        {rank}
      </span>

      <div className="relative h-24 w-16 shrink-0 overflow-hidden rounded-md bg-neutral-900">
        {poster ? (
          <Image
            src={poster}
            alt=""
            fill
            sizes="64px"
            className="object-cover"
          />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `linear-gradient(150deg, hsl(${titleHue(
                match.title,
              )} 45% 24%), hsl(${(titleHue(match.title) + 40) % 360} 40% 13%))`,
            }}
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2 className="font-semibold">{match.title}</h2>
          <span className="text-xs text-white/40">
            {[match.releaseYear, length].filter(Boolean).join(" · ")}
          </span>
          {match.mutualRevisit && match.seriesStatus === "Returning Series" && (
            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
              Revisit
            </span>
          )}
        </div>

        {match.overview && (
          <p className="mt-1 line-clamp-2 text-xs text-white/45">
            {match.overview}
          </p>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-medium text-white/70">
            {match.totalScore}/{maxScore} keen
          </span>
          {match.rtScore !== null && (
            <span className="text-white/50">{match.rtScore}% RT</span>
          )}
          {match.imdbRating !== null && (
            <span className="text-white/50">
              {match.imdbRating.toFixed(1)} IMDb
            </span>
          )}
          {services.map((service) => (
            <span
              key={service}
              className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/70"
            >
              {groupLabel(service)}
            </span>
          ))}
        </div>
      </div>
    </article>
  );
}

function EmptyResults({
  code,
  people,
  everyoneRated,
  isParticipant,
}: {
  code: string;
  people: Array<{ ratingCount: number }>;
  everyoneRated: boolean;
  isParticipant: boolean;
}) {
  // The three ways to have no matches are genuinely different problems, and a
  // single generic message would leave people stuck.
  let message: string;
  if (people.length < 2) {
    message =
      "Nobody else has joined yet. Send them the code and you'll see matches once you've both rated the same titles.";
  } else if (!everyoneRated) {
    message =
      "Someone in the session hasn't rated anything yet. Matches appear once everyone has weighed in on the same titles.";
  } else {
    message =
      "You've both rated, but there's no overlap yet — either you haven't rated the same titles, or one of you vetoed everything you have in common.";
  }

  return (
    <div className="rounded-xl border border-dashed border-white/15 px-6 py-16 text-center">
      <p className="mx-auto max-w-md text-white/60">{message}</p>
      {isParticipant && (
        <Link
          href={`/s/${code}`}
          className="mt-6 inline-block rounded-lg bg-white px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-white/90"
        >
          Rate some titles
        </Link>
      )}
    </div>
  );
}
