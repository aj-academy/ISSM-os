import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DRIVES,
  PLACEMENTS_MY_ASSESSMENTS,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_SELECTION_STATUS,
} from "@/lib/placement/paths";
import type {
  PlacementStaffSummary,
  PlacementStudentSummary,
} from "@/server/services/placement/dashboard-summary";

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold text-[var(--issm-navy)]">{value}</p>
    </div>
  );
}

export function PlacementStaffSummaryCards({
  summary,
  variant,
}: {
  summary: PlacementStaffSummary;
  variant: "head" | "coordinator";
}) {
  const title = variant === "head" ? "Placement overview" : "Operational queue";
  const description =
    variant === "head"
      ? "Companies and drive lifecycle visibility for Placement Head."
      : "Active and upcoming work for day-to-day Placement operations.";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {summary.loadError ? (
          <p className="text-sm text-[var(--issm-danger)]">{summary.loadError}</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Stat label="Companies" value={summary.companyTotal} />
          <Stat label="Active companies" value={summary.companyActive} />
          <Stat label="Open drives" value={summary.drivesOpen} />
          <Stat label="In progress" value={summary.drivesInProgress} />
          <Stat label="Registration closed" value={summary.drivesRegistrationClosed} />
          <Stat label="Draft drives" value={summary.drivesDraft} />
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link
            href={PLACEMENTS_COMPANIES}
            className="font-medium text-[var(--issm-brand-dark)] hover:underline"
          >
            Companies →
          </Link>
          <Link
            href={PLACEMENTS_DRIVES}
            className="font-medium text-[var(--issm-brand-dark)] hover:underline"
          >
            Drives →
          </Link>
          <Link
            href={`${PLACEMENTS_DRIVES}?status=IN_PROGRESS`}
            className="font-medium text-[var(--issm-brand-dark)] hover:underline"
          >
            Attendance-ready drives →
          </Link>
        </div>
        <p className="text-xs text-[var(--issm-muted)]">
          Eligibility, registrations, attendance, assessments, and selection stages open from each
          drive workspace.
        </p>
      </CardContent>
    </Card>
  );
}

export function PlacementStudentSummaryCards({
  summary,
}: {
  summary: PlacementStudentSummary;
}) {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">My Placement status</CardTitle>
          <CardDescription>Your eligible open drives and responses only.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {summary.loadError ? (
            <p className="text-sm text-[var(--issm-danger)]">{summary.loadError}</p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Open eligible" value={summary.openEligible} />
            <Stat label="Awaiting response" value={summary.awaitingResponse} />
            <Stat label="Registered" value={summary.registered} />
            <Stat label="Not interested" value={summary.notInterested} />
          </div>
          <Link
            href={PLACEMENTS_MY_DRIVES}
            className="inline-block text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
          >
            Open My drives →
          </Link>
          <Link
            href={PLACEMENTS_MY_ASSESSMENTS}
            className="ml-4 inline-block text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
          >
            Open My assessments →
          </Link>
          <Link
            href={PLACEMENTS_MY_SELECTION_STATUS}
            className="ml-4 inline-block text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
          >
            Open My selection status →
          </Link>
        </CardContent>
      </Card>

      {summary.opportunities.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Eligible opportunities</CardTitle>
            <CardDescription>Company and drive details for you only.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {summary.opportunities.slice(0, 5).map((row) => (
              <div
                key={row.drive_id}
                className="border-b border-[var(--issm-line)] pb-3 last:border-b-0 last:pb-0"
              >
                <p className="text-sm font-medium text-[var(--issm-navy)]">
                  {row.drive_code} — {row.title}
                </p>
                <p className="text-xs text-[var(--issm-muted)]">
                  {row.company_name || "Company"}
                  {row.existing_response ? ` · ${row.existing_response}` : " · Response pending"}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
