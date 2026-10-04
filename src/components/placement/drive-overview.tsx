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
  PLACEMENT_APPLICATION_AUDIENCE_LABELS,
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  type PlacementApplicationAudience,
  type PlacementDriveStatus,
  type PlacementEmploymentType,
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
  currentRound = null,
  signals = EMPTY_DRIVE_OVERVIEW_SIGNALS,
}: {
  drive: DriveLike;
  driveId: string;
  timeZone?: string | null;
  basePath?: string;
  counts?: DriveOverviewCounts | null;
  currentRound?: DriveOverviewRound | null;
  signals?: DriveOverviewSignals;
}) {
  const status = String(drive.status ?? "") as PlacementDriveStatus;
  const employment =
    PLACEMENT_EMPLOYMENT_TYPE_LABELS[String(drive.employment_type) as PlacementEmploymentType] ??
    String(drive.employment_type ?? "—");
  const audience =
    PLACEMENT_APPLICATION_AUDIENCE_LABELS[String(drive.application_audience) as PlacementApplicationAudience] ??
    "Restricted";
  const next = deriveDriveAttention(status, counts, signals);

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs text-[var(--issm-muted)]">Employment</p>
          <p className="text-sm font-semibold text-[var(--issm-navy)]">{employment}</p>
        </div>
        <div>
          <p className="text-xs text-[var(--issm-muted)]">Application audience</p>
          <p className="text-sm font-semibold text-[var(--issm-navy)]">{audience}</p>
        </div>
      </section>

      {asOptionalString(drive.job_description) ? (
        <section>
          <h3 className="text-sm font-semibold text-[var(--issm-navy)]">Requirement</h3>
          <p className="mt-1 whitespace-pre-line text-sm text-[var(--issm-navy)]">
            {String(drive.job_description)}
          </p>
        </section>
      ) : null}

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
      </p>
    </div>
  );
}
