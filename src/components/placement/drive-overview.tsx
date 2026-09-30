import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatDriveDateTime } from "@/lib/placement/drive-lifecycle";
import { driveWorkspaceHref, type DriveWorkspaceTabKey } from "@/lib/placement/drive-workspace-nav";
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

const NEXT_ACTION: Partial<
  Record<
    PlacementDriveStatus,
    { title: string; detail: string; href: DriveWorkspaceTabKey; cta: string }
  >
> = {
  DRAFT: {
    title: "Configure eligibility",
    detail: "Choose who can register, then open the drive.",
    href: "eligibility",
    cta: "Run eligibility",
  },
  OPEN: {
    title: "Review registrations",
    detail: "Students can register while this drive is open.",
    href: "registrations",
    cta: "Review registrations",
  },
  REGISTRATION_CLOSED: {
    title: "Start the drive",
    detail: "Start the drive from the drives list, then mark attendance.",
    href: "attendance",
    cta: "Open attendance",
  },
  IN_PROGRESS: {
    title: "Mark attendance",
    detail: "Not marked is not the same as absent.",
    href: "attendance",
    cta: "Mark attendance",
  },
  COMPLETED: {
    title: "Review outcomes",
    detail: "Offers and joining stay available after the drive is completed.",
    href: "offers",
    cta: "Open offers",
  },
};

const OPS: { key: DriveWorkspaceTabKey; title: string }[] = [
  { key: "registrations", title: "Students" },
  { key: "assessments", title: "Hiring process" },
  { key: "offers", title: "Offers and joining" },
];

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
}: {
  drive: DriveLike;
  driveId: string;
  timeZone?: string | null;
  basePath?: string;
  counts?: DriveOverviewCounts | null;
  companyName?: string | null;
  currentRound?: DriveOverviewRound | null;
}) {
  const status = String(drive.status ?? "") as PlacementDriveStatus;
  const statusLabel = PLACEMENT_DRIVE_STATUS_LABELS[status] ?? status;
  const employment =
    PLACEMENT_EMPLOYMENT_TYPE_LABELS[String(drive.employment_type) as PlacementEmploymentType] ??
    String(drive.employment_type ?? "—");
  const workMode =
    PLACEMENT_WORK_MODE_LABELS[String(drive.work_mode) as PlacementWorkMode] ??
    String(drive.work_mode ?? "—");
  const next = NEXT_ACTION[status];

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
          <h3 className="text-sm font-semibold text-[var(--issm-navy)]">Current hiring round</h3>
          <p className="mt-1 text-sm text-[var(--issm-navy)]">
            {currentRound.name}
            <span className="text-[var(--issm-muted)]"> · {currentRound.status}</span>
          </p>
        </section>
      ) : null}

      {counts && counts.awaitingJoining > 0 ? (
        <section className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--issm-navy)]">
            {counts.awaitingJoining} accepted offer
            {counts.awaitingJoining === 1 ? "" : "s"} awaiting joining
          </p>
          <Button asChild size="sm">
            <Link href={driveWorkspaceHref(driveId, "joining", basePath)}>Review joining</Link>
          </Button>
        </section>
      ) : null}

      {next ? (
        <section className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--issm-line)] py-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--issm-navy)]">{next.title}</h3>
            <p className="mt-1 text-sm text-[var(--issm-muted)]">{next.detail}</p>
            {status === "OPEN" && counts ? (
              <p className="mt-1 text-sm text-[var(--issm-navy)]">
                {counts.registered} / {counts.eligible} eligible students registered.
              </p>
            ) : null}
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

      <section className="space-y-3">
        <h3 className="text-base font-semibold text-[var(--issm-navy)]">Operations</h3>
        <ul className="divide-y divide-[var(--issm-line)] border-y border-[var(--issm-line)]">
          {OPS.map((item) => (
            <li key={item.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="text-sm font-medium text-[var(--issm-navy)]">{item.title}</span>
              <Button asChild variant="outline" size="sm">
                <Link href={driveWorkspaceHref(driveId, item.key, basePath)}>Open {item.title}</Link>
              </Button>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-xs text-[var(--issm-muted)]">
        Drive end {formatDriveDateTime(asOptionalString(drive.drive_end_at), timeZone)}
        {asOptionalString(drive.job_location) ? ` · ${String(drive.job_location)}` : ""}
      </p>
    </div>
  );
}
