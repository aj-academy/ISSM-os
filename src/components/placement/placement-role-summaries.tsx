import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  PLACEMENTS_MY_ASSESSMENTS,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_SELECTION_STATUS,
} from "@/lib/placement/paths";
import type {
  PlacementStaffSummary,
  PlacementStudentSummary,
} from "@/server/services/placement/dashboard-summary";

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

export function PlacementStudentSummaryCards({
  summary,
}: {
  summary: PlacementStudentSummary;
}) {
  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--issm-navy)]">My status</h2>
        <p className="mt-1 text-sm text-[var(--issm-muted)]">
          Your eligible open drives and responses.
        </p>
      </div>

      {summary.loadError ? (
        <p className="text-sm text-[var(--issm-danger)]" role="alert">
          {summary.loadError}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Open eligible" value={summary.openEligible} emphasis="primary" />
        <Kpi label="Awaiting response" value={summary.awaitingResponse} emphasis="primary" />
        <Kpi label="Registered" value={summary.registered} />
        <Kpi label="Not interested" value={summary.notInterested} />
      </div>

      <div className="flex flex-wrap gap-3">
        <Button asChild size="sm">
          <Link href={PLACEMENTS_MY_DRIVES}>My drives</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={PLACEMENTS_MY_ASSESSMENTS}>My assessments</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={PLACEMENTS_MY_SELECTION_STATUS}>My selection status</Link>
        </Button>
      </div>

      {summary.opportunities.length > 0 ? (
        <div className="space-y-3 border-t border-[var(--issm-line)] pt-4">
          <h3 className="text-sm font-semibold text-[var(--issm-navy)]">Eligible opportunities</h3>
          <ul className="space-y-3">
            {summary.opportunities.slice(0, 5).map((row) => (
              <li key={row.drive_id}>
                <p className="text-sm font-medium text-[var(--issm-navy)]">
                  {row.drive_code} — {row.title}
                </p>
                <p className="text-xs text-[var(--issm-muted)]">
                  {row.company_name || "Company"}
                  {row.existing_response ? ` · ${row.existing_response}` : " · Response pending"}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
