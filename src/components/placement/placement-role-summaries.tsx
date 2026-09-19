import type { PlacementStaffSummary } from "@/server/services/placement/dashboard-summary";

function Kpi({
  label,
  value,
  emphasis = "secondary",
}: {
  label: string;
  value: number;
  emphasis?: "primary" | "secondary";
}) {
  return (
    <div
      className={
        emphasis === "primary"
          ? "rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-4 py-3"
          : "rounded-md px-3 py-2"
      }
    >
      <p className="text-xs text-[var(--issm-muted)]">{label}</p>
      <p
        className={
          emphasis === "primary"
            ? "mt-1 text-2xl font-semibold text-[var(--issm-navy)]"
            : "mt-1 text-lg font-semibold text-[var(--issm-navy)]"
        }
      >
        {value}
      </p>
    </div>
  );
}

export function PlacementStaffSummaryCards({
  summary,
}: {
  summary: PlacementStaffSummary;
  variant: "head" | "coordinator";
}) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-[var(--issm-navy)]">Overview</h2>
        <p className="mt-1 text-sm text-[var(--issm-muted)]">
          Current companies and drive lifecycle counts for this institution.
        </p>
      </div>

      {summary.loadError ? (
        <p className="text-sm text-[var(--issm-danger)]" role="alert">
          {summary.loadError}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Kpi label="Companies" value={summary.companyTotal} emphasis="primary" />
        <Kpi label="Active companies" value={summary.companyActive} emphasis="primary" />
        <Kpi label="Open drives" value={summary.drivesOpen} emphasis="primary" />
        <Kpi label="In progress" value={summary.drivesInProgress} />
        <Kpi label="Registration closed" value={summary.drivesRegistrationClosed} />
        <Kpi label="Draft drives" value={summary.drivesDraft} />
      </div>
    </section>
  );
}
