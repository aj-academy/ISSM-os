export default function AdmissionsApplicationsLoading() {
  return (
    <div className="max-w-full space-y-3 px-1 py-2" aria-busy="true" aria-label="Loading applications">
      <div className="h-8 w-48 animate-pulse rounded bg-[var(--issm-line)]/60" />
      <div className="h-24 animate-pulse rounded-[10px] border border-dashed border-[var(--issm-line)]" />
      <div className="h-64 animate-pulse rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-line)]/30" />
    </div>
  );
}
