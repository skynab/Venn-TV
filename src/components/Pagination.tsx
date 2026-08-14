import Link from "next/link";

import type { ParamRecord } from "@/lib/search-params";

interface Props {
  page: number;
  pageCount: number;
  params: ParamRecord;
  /** "/" for browse, "/s/<code>" inside a session. */
  basePath: string;
}

/**
 * Shared by browse and the in-session grid. Without it the session view
 * renders only the first page, leaving the rest of the catalog impossible to
 * rate.
 */
export function Pagination({ page, pageCount, params, basePath }: Props) {
  if (pageCount <= 1) return null;

  const href = (target: number) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (key === "page") continue;
      const raw = Array.isArray(value) ? value[0] : value;
      if (raw) next.set(key, raw);
    }
    if (target > 1) next.set("page", String(target));
    const query = next.toString();
    return query ? `${basePath}?${query}` : basePath;
  };

  return (
    <nav
      aria-label="Pagination"
      className="mt-10 flex items-center justify-between text-sm"
    >
      {page > 1 ? (
        <Link
          href={href(page - 1)}
          className="rounded px-2 py-1 text-white/70 transition hover:text-white"
        >
          ← Previous
        </Link>
      ) : (
        <span className="px-2 py-1 text-white/20">← Previous</span>
      )}

      <span className="text-white/40">
        Page {page} of {pageCount}
      </span>

      {page < pageCount ? (
        <Link
          href={href(page + 1)}
          className="rounded px-2 py-1 text-white/70 transition hover:text-white"
        >
          Next →
        </Link>
      ) : (
        <span className="px-2 py-1 text-white/20">Next →</span>
      )}
    </nav>
  );
}
