import { TitleGridSkeleton } from "@/components/TitleGridSkeleton";

export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-8 lg:px-8">
      <div className="mb-10 space-y-2">
        <div className="h-9 w-40 animate-pulse rounded bg-white/10" />
        <div className="h-4 w-56 animate-pulse rounded bg-white/[0.07]" />
      </div>
      <div className="grid gap-10 lg:grid-cols-[240px_1fr]">
        <div className="hidden space-y-4 lg:block">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="space-y-2">
              <div className="h-4 w-24 animate-pulse rounded bg-white/10" />
              <div className="h-8 w-full animate-pulse rounded bg-white/[0.05]" />
            </div>
          ))}
        </div>
        <TitleGridSkeleton />
      </div>
    </div>
  );
}
