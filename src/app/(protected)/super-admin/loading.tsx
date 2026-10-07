/** Content-slot skeleton only — persistent Super Admin shell stays mounted. */
export default function Loading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading">
      <div className="space-y-2">
        <div className="h-5 w-40 animate-pulse rounded bg-[var(--issm-line)]/70" />
        <div className="h-4 w-72 max-w-full animate-pulse rounded bg-[var(--issm-line)]/50" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="h-[88px] animate-pulse rounded-md border border-[var(--issm-line)] bg-white"
          />
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="h-48 animate-pulse rounded-md border border-[var(--issm-line)] bg-white" />
        <div className="h-48 animate-pulse rounded-md border border-[var(--issm-line)] bg-white" />
      </div>
      <div className="h-40 animate-pulse rounded-md border border-[var(--issm-line)] bg-white" />
    </div>
  );
}
