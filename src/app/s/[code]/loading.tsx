import { TitleGridSkeleton } from "@/components/TitleGridSkeleton";

export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-8 lg:px-8">
      <div className="mb-8 h-[86px] w-full animate-pulse rounded-xl border border-white/10 bg-white/[0.03]" />
      <div className="mb-6 space-y-2">
        <div className="h-7 w-48 animate-pulse rounded bg-white/10" />
        <div className="h-4 w-64 animate-pulse rounded bg-white/[0.07]" />
      </div>
      <TitleGridSkeleton />
    </div>
  );
}
