/**
 * Placeholder grid shown while a page streams in.
 *
 * Every browse view is `force-dynamic`, so each filter change is a real
 * round trip. Against a local database that is imperceptible; against Neon
 * with a full catalog it is long enough that a blank screen reads as broken.
 */
export function TitleGridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <ul
      className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4"
      aria-hidden
    >
      {Array.from({ length: count }, (_, i) => (
        <li
          key={i}
          className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]"
        >
          <div className="aspect-[2/3] w-full animate-pulse bg-white/[0.06]" />
          <div className="space-y-2 p-3">
            <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/10" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-white/[0.07]" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.07]" />
          </div>
        </li>
      ))}
    </ul>
  );
}
