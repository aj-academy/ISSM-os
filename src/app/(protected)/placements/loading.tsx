export default function Loading() {
  return (
    <div className="space-y-4 p-6" aria-busy="true" aria-label="Loading placements">
      <div className="h-7 w-48 animate-pulse rounded bg-zinc-200" />
      <div className="h-4 w-72 animate-pulse rounded bg-zinc-100" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-24 animate-pulse rounded border border-zinc-200 bg-zinc-50" />
        <div className="h-24 animate-pulse rounded border border-zinc-200 bg-zinc-50" />
        <div className="h-24 animate-pulse rounded border border-zinc-200 bg-zinc-50" />
      </div>
    </div>
  );
}
