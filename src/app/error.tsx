"use client";

import { useEffect } from "react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-md px-5 py-24 text-center">
      <h1 className="text-2xl font-bold">Something broke</h1>
      <p className="mt-2 text-sm text-white/50">
        That&apos;s on us. Your ratings are saved — retrying is safe.
      </p>

      <button
        type="button"
        onClick={reset}
        className="mt-8 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-neutral-950 transition hover:bg-white/90"
      >
        Try again
      </button>

      {/* The digest is the only handle on the server-side log for this error. */}
      {error.digest && (
        <p className="mt-6 font-mono text-xs text-white/25">{error.digest}</p>
      )}
    </div>
  );
}
