"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { sessionStatusAction } from "@/app/actions";

interface Person {
  id: string;
  isOwner: boolean;
  ratingCount: number;
}

interface Props {
  code: string;
  people: Person[];
  youId: string;
  matchCount: number;
}

/** Slow enough to be free, fast enough that a friend joining feels immediate. */
const POLL_MS = 8000;

export function SessionBar({
  code,
  people: initialPeople,
  youId,
  matchCount: initialMatchCount,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [live, setLive] = useState({
    people: initialPeople,
    matchCount: initialMatchCount,
  });

  /*
   * Fresh server props must win over polled state, or your own rating count
   * would lag by up to a poll interval after you rate something — the page
   * revalidates instantly, but the bar would still be showing the last polled
   * number. Adjusting state during render is React's documented way to reset
   * on a prop change; doing it in an effect renders the stale value first.
   */
  const [seed, setSeed] = useState({
    people: initialPeople,
    matchCount: initialMatchCount,
  });
  if (
    seed.people !== initialPeople ||
    seed.matchCount !== initialMatchCount
  ) {
    const next = { people: initialPeople, matchCount: initialMatchCount };
    setSeed(next);
    setLive(next);
  }

  const { people, matchCount } = live;
  const failures = useRef(0);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      // Nothing changes for a backgrounded tab, and mobile browsers throttle
      // these anyway — skipping keeps a forgotten tab from polling all night.
      if (document.visibilityState !== "visible") return;

      try {
        const data = await sessionStatusAction(code);
        if (cancelled) return;
        if (!data.ok) throw new Error(data.error);

        failures.current = 0;
        setLive({ people: data.people, matchCount: data.matchCount });
      } catch {
        // Give up after repeated failures rather than hammering a dead
        // endpoint; the page still works, it just stops self-updating.
        failures.current += 1;
        if (failures.current >= 4) clearInterval(timer);
      }
    }

    const timer = setInterval(poll, POLL_MS);
    document.addEventListener("visibilitychange", poll);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [code]);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard is unavailable over plain http on some browsers; the code is
      // displayed in full anyway, so there is nothing to recover from.
    }
  }

  const others = people.filter((p) => p.id !== youId);
  const you = people.find((p) => p.id === youId);

  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div>
          <p className="text-[11px] uppercase tracking-wide text-white/40">
            Share this code
          </p>
          <div className="mt-0.5 flex items-center gap-2">
            <code className="font-mono text-lg font-semibold tracking-wider">
              {code}
            </code>
            <button
              type="button"
              onClick={copyCode}
              className="rounded border border-white/15 px-2 py-0.5 text-[11px] text-white/60 transition hover:border-white/40 hover:text-white"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        <div className="text-sm text-white/60">
          {/*
            The count doubles as the entry point to reviewing your ratings —
            it is the thing you look at when wondering "what did I say about
            that one?", so it is where you expect to be able to click through.
          */}
          <p>
            You&apos;ve rated{" "}
            {(you?.ratingCount ?? 0) > 0 ? (
              <Link
                href={`/s/${code}?mode=mine`}
                className="font-semibold text-white underline decoration-white/30 underline-offset-4 transition hover:decoration-white"
              >
                {you?.ratingCount}
              </Link>
            ) : (
              <strong className="text-white">0</strong>
            )}
          </p>
          {others.length === 0 ? (
            <p className="text-white/40">Waiting for someone to join</p>
          ) : (
            <p className="text-white/40">
              {others.length === 1
                ? `Your friend has rated ${others[0].ratingCount}`
                : `${others.length} others have joined`}
            </p>
          )}
        </div>
      </div>

      <Link
        href={`/s/${code}/results`}
        className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-neutral-950 transition hover:bg-white/90"
      >
        See matches
        {matchCount > 0 && (
          <span className="ml-1.5 rounded-full bg-neutral-950/10 px-1.5 text-xs">
            {matchCount}
          </span>
        )}
      </Link>
    </div>
  );
}
