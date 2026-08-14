import Link from "next/link";

/**
 * The realistic way to land here is mistyping a session code, so the copy
 * leads with that rather than a generic "page not found".
 */
export default function NotFound() {
  return (
    <div className="mx-auto w-full max-w-md px-5 py-24 text-center">
      <p className="font-mono text-sm text-white/30">404</p>
      <h1 className="mt-2 text-2xl font-bold">Nothing here</h1>
      <p className="mt-2 text-sm text-white/50">
        If you were opening a session, double-check the code — they&apos;re ten
        characters, no zeros or ones.
      </p>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          href="/session/new"
          className="rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-neutral-950 transition hover:bg-white/90"
        >
          Enter a code
        </Link>
        <Link
          href="/"
          className="rounded-lg border border-white/20 px-4 py-2.5 text-sm font-semibold transition hover:bg-white/10"
        >
          Browse titles
        </Link>
      </div>
    </div>
  );
}
