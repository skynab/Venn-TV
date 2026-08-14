/** Human-readable total watch time: 95 -> "1h 35m", 2790 -> "46h 30m". */
export function formatRuntime(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function formatSeasons(seasons: number | null | undefined): string | null {
  if (!seasons || seasons <= 0) return null;
  return seasons === 1 ? "1 season" : `${seasons} seasons`;
}

export function tmdbImage(
  posterPath: string | null | undefined,
  size: "w185" | "w342" | "w500" = "w342",
): string | null {
  return posterPath ? `https://image.tmdb.org/t/p/${size}${posterPath}` : null;
}

/**
 * A stable hue per title, so the placeholder for a poster-less entry is at
 * least consistent between renders instead of flickering.
 */
export function titleHue(title: string): number {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) % 360;
  }
  return hash;
}
