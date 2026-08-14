"use client";

import { useOptimistic, useState, useTransition } from "react";

import { rateAction } from "@/app/actions";

export const FACES = [
  { score: -1, emoji: "🙁", label: "No thanks" },
  { score: 0, emoji: "😐", label: "Neutral" },
  { score: 1, emoji: "🙂", label: "Sounds good" },
  { score: 2, emoji: "🤩", label: "Very keen" },
] as const;

interface Props {
  code: string;
  titleId: number;
  score?: number;
  revisit?: boolean;
  /** Series that could get another season, so revisit is worth offering. */
  canRevisit?: boolean;
}

export function RatingControl({
  code,
  titleId,
  score,
  revisit = false,
  canRevisit = false,
}: Props) {
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // The grid re-renders from the server after each write, so show the new
  // choice immediately rather than waiting a round trip.
  const [optimistic, setOptimistic] = useOptimistic<
    { score: number | undefined; revisit: boolean },
    { score: number | undefined; revisit: boolean }
  >({ score, revisit }, (_state, next) => next);

  function submit(nextScore: number, nextRevisit: boolean) {
    startTransition(async () => {
      setOptimistic({ score: nextScore, revisit: nextRevisit });
      const result = await rateAction({
        code,
        titleId,
        score: nextScore,
        revisit: nextRevisit,
      });
      setError(result?.error ?? null);
    });
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="group"
        aria-label="How do you feel about this?"
        className="flex gap-1"
      >
        {FACES.map((face) => {
          const active = optimistic.score === face.score;
          return (
            <button
              key={face.score}
              type="button"
              onClick={() => submit(face.score, optimistic.revisit)}
              aria-pressed={active}
              title={face.label}
              className={`flex-1 rounded-md border py-1.5 text-base leading-none transition ${
                active
                  ? "border-white bg-white/15"
                  : "border-white/10 bg-white/5 opacity-50 hover:opacity-100"
              }`}
            >
              <span aria-hidden>{face.emoji}</span>
              <span className="sr-only">{face.label}</span>
            </button>
          );
        })}
      </div>

      {canRevisit && optimistic.score !== undefined && optimistic.score >= 0 && (
        <label className="flex items-center gap-1.5 text-[11px] text-white/50">
          <input
            type="checkbox"
            checked={optimistic.revisit}
            onChange={(e) =>
              submit(optimistic.score ?? 0, e.target.checked)
            }
            className="h-3 w-3 accent-emerald-400"
          />
          Ping us when there&apos;s more
        </label>
      )}

      {error && <p className="text-[11px] text-red-400">{error}</p>}
    </div>
  );
}
