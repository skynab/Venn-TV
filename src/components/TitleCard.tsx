import Image from "next/image";

import type { BrowseTitle } from "@/lib/browse";
import { formatRuntime, formatSeasons, titleHue, tmdbImage } from "@/lib/format";
import { groupLabel } from "@/lib/provider-groups";

interface Props {
  title: BrowseTitle;
  services?: string[];
  /** Rating control or any other action rendered under the metadata. */
  action?: React.ReactNode;
}

export function TitleCard({ title, services = [], action }: Props) {
  const poster = tmdbImage(title.posterPath);
  const runtime = formatRuntime(title.totalRuntimeMinutes);
  const seasons = formatSeasons(title.numberOfSeasons);

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] transition hover:border-white/25 hover:bg-white/[0.06]">
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-neutral-900">
        {poster ? (
          <Image
            src={poster}
            alt=""
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 220px"
            className="object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <PosterFallback title={title.title} />
        )}

        {title.seriesStatus === "Returning Series" && (
          <span className="absolute left-2 top-2 rounded-full bg-emerald-500/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-950">
            Returning
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <div>
          <h3 className="text-sm font-semibold leading-tight text-white">
            {title.title}
          </h3>
          <p className="mt-0.5 text-xs text-white/45">
            {[
              title.releaseYear,
              title.mediaType === "tv" ? seasons : runtime,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>

        <Scores title={title} />

        {services.length > 0 && (
          <ul className="flex flex-wrap gap-1">
            {services.map((service) => (
              <li
                key={service}
                className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/70"
              >
                {groupLabel(service)}
              </li>
            ))}
          </ul>
        )}

        {title.overview && <Synopsis overview={title.overview} />}

        {action && <div className="mt-auto pt-1">{action}</div>}
      </div>
    </article>
  );
}

/**
 * Rating a long deck means hitting titles you simply don't recognise, and a
 * poster plus a score is not enough to judge those. The overview is already
 * loaded with the row, so revealing it costs nothing.
 *
 * A native <details> keeps this a server component and gets keyboard support
 * and correct semantics without any client JS.
 */
function Synopsis({ overview }: { overview: string }) {
  return (
    <details className="group/synopsis text-xs">
      <summary className="cursor-pointer list-none text-white/45 transition hover:text-white/75 [&::-webkit-details-marker]:hidden">
        <span className="group-open/synopsis:hidden">What&apos;s this? +</span>
        <span className="hidden group-open/synopsis:inline">Hide −</span>
      </summary>
      <p className="mt-1.5 leading-relaxed text-white/60">{overview}</p>
    </details>
  );
}

function Scores({ title }: { title: BrowseTitle }) {
  const hasAny =
    title.rtScore !== null ||
    title.imdbRating !== null ||
    title.tmdbRating !== null;

  if (!hasAny) return null;

  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {title.rtScore !== null && (
        <li className="flex items-center gap-1">
          {/*
            Rotten Tomatoes' own palette is red for fresh and green for rotten,
            which only reads correctly alongside their tomato and splat icons.
            With a plain dot it inverts the near-universal green-is-good
            convention, so a 30% would look like a recommendation. Every seed
            fixture happens to score 83+, so this path never shows locally —
            but a real catalog is full of low scores.
          */}
          <span
            className={
              title.rtScore >= 60 ? "text-emerald-400" : "text-red-400"
            }
            aria-hidden
          >
            {title.rtScore >= 60 ? "●" : "○"}
          </span>
          <span className="text-white/70">{title.rtScore}%</span>
          <span className="sr-only">
            on Rotten Tomatoes ({title.rtScore >= 60 ? "fresh" : "rotten"})
          </span>
        </li>
      )}
      {title.imdbRating !== null && (
        <li className="text-white/70">
          <span className="font-semibold text-amber-400">IMDb</span>{" "}
          {title.imdbRating.toFixed(1)}
        </li>
      )}
      {title.rtScore === null && title.imdbRating === null && (
        <li className="text-white/50">TMDB {title.tmdbRating?.toFixed(1)}</li>
      )}
    </ul>
  );
}

/**
 * Poster-less titles are common before an ingest completes, and will always
 * exist for a few obscure entries — so this needs to look deliberate rather
 * than broken.
 */
function PosterFallback({ title }: { title: string }) {
  const hue = titleHue(title);
  return (
    <div
      className="flex h-full w-full items-center justify-center p-4 text-center"
      style={{
        background: `linear-gradient(150deg, hsl(${hue} 45% 22%), hsl(${
          (hue + 40) % 360
        } 40% 12%))`,
      }}
    >
      <span className="text-sm font-semibold leading-snug text-white/80">
        {title}
      </span>
    </div>
  );
}
