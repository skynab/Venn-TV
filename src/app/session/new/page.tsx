import Link from "next/link";

import { startSessionAction } from "@/app/actions";
import { JoinForm } from "@/components/JoinForm";

export const dynamic = "force-dynamic";

export default function NewSessionPage() {
  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-16 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight">Start matching</h1>
      <p className="mt-2 text-white/50">
        Rate a handful of titles, send the code to whoever you&apos;re watching
        with, and Venn-TV ranks what you both actually want.
      </p>

      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="font-semibold">Start fresh</h2>
          <p className="mt-1 text-sm text-white/50">
            Creates a session and gives you a code to share.
          </p>
          <form action={startSessionAction} className="mt-5">
            <button
              type="submit"
              className="w-full rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-neutral-950 transition hover:bg-white/90"
            >
              Create a session
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="font-semibold">Got a code?</h2>
          <p className="mt-1 text-sm text-white/50">
            Join your friend&apos;s session and rate their list.
          </p>
          <div className="mt-5">
            <JoinForm submitLabel="Join" />
          </div>
        </section>
      </div>

      <p className="mt-10 text-xs text-white/35">
        No accounts, no email. Anyone with the code can see the session&apos;s
        ratings, so only share it with the person you&apos;re watching with.
      </p>

      <Link
        href="/"
        className="mt-6 inline-block text-sm text-white/50 underline underline-offset-4 hover:text-white"
      >
        ← Back to browse
      </Link>
    </div>
  );
}
