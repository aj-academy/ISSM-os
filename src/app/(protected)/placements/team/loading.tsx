export default function PlacementsTeamLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <div className="h-5 w-24 animate-pulse rounded bg-[var(--issm-line)]" />
        <div className="mt-2 h-3 w-72 max-w-full animate-pulse rounded bg-[var(--issm-line)]" />
      </div>
      <div className="h-10 w-full max-w-md animate-pulse rounded-[10px] bg-[var(--issm-line)]" />
      <div className="h-48 w-full animate-pulse rounded-md border border-[var(--issm-line)] bg-white" />
      <p className="sr-only">Loading Placement Team…</p>
    </div>
  );
}
