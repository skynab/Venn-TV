"use client";

import { useActionState } from "react";

import { joinSessionAction, type JoinState } from "@/app/actions";

interface Props {
  /** When set, the code is fixed and no input is shown (opening an invite). */
  presetCode?: string;
  submitLabel: string;
}

export function JoinForm({ presetCode, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState<JoinState, FormData>(
    joinSessionAction,
    {},
  );

  return (
    <form action={formAction} className="w-full">
      <div className={presetCode ? "" : "flex gap-2"}>
        {presetCode ? (
          <input type="hidden" name="code" value={presetCode} />
        ) : (
          <input
            name="code"
            required
            placeholder="e.g. k4m9xp2rtb"
            autoComplete="off"
            spellCheck={false}
            aria-label="Session code"
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 py-2.5 font-mono text-sm text-white placeholder:text-white/25 focus:border-white/40 focus:outline-none"
          />
        )}
        <button
          type="submit"
          disabled={pending}
          className={
            presetCode
              ? "w-full rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-neutral-950 transition hover:bg-white/90 disabled:opacity-60"
              : "rounded-lg border border-white/20 px-4 py-2.5 text-sm font-semibold transition hover:bg-white/10 disabled:opacity-60"
          }
        >
          {pending ? "…" : submitLabel}
        </button>
      </div>

      {state.error && (
        <p className="mt-2 text-xs text-red-400" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
