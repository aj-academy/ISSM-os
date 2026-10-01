import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatDriveDateTime } from "@/lib/placement/drive-lifecycle";
import {
  deriveDriveAttention,
  EMPTY_DRIVE_OVERVIEW_SIGNALS,
  type DriveOverviewSignals,
} from "@/lib/placement/drive-student-journey";
import { driveWorkspaceHref } from "@/lib/placement/drive-workspace-nav";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import {
  PLACEMENT_DRIVE_STATUS_LABELS,
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_WORK_MODE_LABELS,
  type PlacementDriveStatus,
  type PlacementEmploymentType,
  type PlacementWorkMode,
} from "@/types/placement";

type DriveLike = Record<string, unknown>;

export type DriveOverviewCounts = {
  eligible: number;
  registered: number;
  present: number;
  finalSelected: number;
  offersIssued: number;
  accepted: number;
  joined: number;
  awaitingJoining: number;
};

export type DriveOverviewRound = {
  name: string;
  status: string;
};

function companyLabel(drive: DriveLike) {
  const nested = drive.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  if (rec && typeof rec === "object" && rec.company_name) return String(rec.company_name);
  return "";
}

function asOptionalString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-[var(--issm-muted)]">{label}</dt>
      <dd className="text-lg font-semibold text-[var(--issm-navy)]">{value}</dd>
    </div>
  );
}

export function DriveOverview({
  drive,
  driveId,
  timeZone = null,
  basePath = PLACEMENTS_DRIVES,
  counts = null,
  companyName = null,
  currentRound = null,
  signals = EMPTY_DRIVE_OVERVIEW_SIGNALS,
}: {
  drive: DriveLike;
  driveId: string;
  timeZone?: string | null;
  basePath?: string;
  counts?: DriveOverviewCounts | null;
  companyName?: string | null;
  currentRound?: DriveOverviewRound | null;
  signals?: DriveOverviewSignals;
}) {
  const status = String(drive.status ?? "") as PlacementDriveStatus;
  const statusLabel = PLACEMENT_DRIVE_STATUS_LABELS[status] ?? status;
  const employment =
    PLACEMENT_EMPLOYMENT_TYPE_LABELS[String(drive.employment_type) as PlacementEmploymentType] ??
    String(drive.employment_type ?? "—");
  const workMode =
    PLACEMENT_WORK_MODE_LABELS[String(drive.work_mode) as PlacementWorkMode] ??
    String(drive.work_mode ?? "—");
  const next = deriveDriveAttention(status, counts, signals);

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs text-[var(--issm-muted)]">Company</p>
          <p className="text-sm font-semibold text-[var(--issm-navy)]">
            {companyName || companyLabel(drive) || "—"}
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--issm-muted)]">Role</p>
          <p className="text-sm font-semibold text-[var(--issm-navy)]">
            {String(drive.job_role ?? "—")}
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--issm-muted)]">Status</p>
          <p className="text-sm font-semibold text-[var(--issm-navy)]">{statusLabel || "—"}</p>
        </div>
        <div>
          <p className="text-xs text-[var(--issm-muted)]">Work</p>
          <p className="text-sm font-semibold text-[var(--issm-navy)]">
            {employment}
            {workMode ? ` · ${workMode}` : ""}
          </p>
        </div>
      </section>

      {counts ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-[var(--issm-line)] py-4 sm:grid-cols-4">
          <Count label="Eligible" value={counts.eligible} />
          <Count label="Registered" value={counts.registered} />
          <Count label="Present" value={counts.present} />
          <Count label="Final selected" value={counts.finalSelected} />
          <Count label="Offers issued" value={counts.offersIssued} />
          <Count label="Accepted" value={counts.accepted} />
          <Count label="Joined" value={counts.joined} />
          <Count label="Awaiting joining" value={counts.awaitingJoining} />
        </dl>
      ) : null}

      {currentRound ? (
        <section>
          <h3 className="text-sm font-semibold text-[var(--issm-navy)]">Latest round</h3>
          <p className="mt-1 text-sm text-[var(--issm-navy)]">
            {currentRound.name}
            <span className="text-[var(--issm-muted)]"> · {currentRound.status}</span>
          </p>
        </section>
      ) : null}

      {next ? (
        <section className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--issm-line)] py-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--issm-navy)]">Operations</h3>
            <p className="mt-1 text-sm font-medium text-[var(--issm-navy)]">{next.title}</p>
            <p className="mt-1 text-sm text-[var(--issm-muted)]">{next.detail}</p>
          </div>
          <Button asChild>
            <Link href={driveWorkspaceHref(driveId, next.href, basePath)}>{next.cta}</Link>
          </Button>
        </section>
      ) : null}

      {String(drive.status) === "CANCELLED" ? (
        <p className="text-sm text-[var(--issm-navy)]">
          Cancellation reason: {asOptionalString(drive.cancellation_reason) || "—"}
        </p>
      ) : null}

      <p className="text-xs text-[var(--issm-muted)]">
        Drive end {formatDriveDateTime(asOptionalString(drive.drive_end_at), timeZone)}
        {asOptionalString(drive.job_location) ? ` · ${String(drive.job_location)}` : ""}
      </p>
    </div>
  );
}
