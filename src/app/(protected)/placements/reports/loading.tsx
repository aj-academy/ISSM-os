export default function Loading() {
  return (
    <div className="space-y-4 p-6" aria-busy="true" aria-label="Loading placement reports">
      <div className="h-7 w-48 animate-pulse rounded bg-zinc-200" />
      <div className="h-10 w-full max-w-xl animate-pulse rounded border border-zinc-200 bg-zinc-50" />
      <div className="h-64 animate-pulse rounded border border-zinc-200 bg-zinc-50" />
    </div>
  );
}
