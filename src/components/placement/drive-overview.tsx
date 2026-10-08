import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatDriveDateTime } from "@/lib/placement/drive-lifecycle";
import {
  deriveDriveAttention,
  EMPTY_DRIVE_OVERVIEW_SIGNALS,
  type DriveOverviewSignals,
} from "@/lib/placement/drive-student-journey";
import { driveWorkspaceHref } from "@/lib/placement/drive-workspace-nav";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { ViewPlacementJdPdfButton } from "@/components/placement/view-jd-pdf-button";
import {
  PLACEMENT_APPLICATION_AUDIENCE_LABELS,
  PLACEMENT_APPLICATION_METHOD_LABELS,
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  type PlacementApplicationAudience,
  type PlacementApplicationMethod,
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

const PALETTE = {
  red: "#E31E24",
  blue: "#173B67",
  navy: "#102A43",
  white: "#FFFFFF",
  page: "#F6F8FB",
  blueSoft: "#EAF2F8",
  redSoft: "#FDEBEC",
  border: "#E5E7EB",
  muted: "#64748B",
} as const;

const paletteStyle = {
  "--drive-red": PALETTE.red,
  "--drive-blue": PALETTE.blue,
  "--drive-navy": PALETTE.navy,
  "--drive-white": PALETTE.white,
  "--drive-page": PALETTE.page,
  "--drive-blue-soft": PALETTE.blueSoft,
  "--drive-red-soft": PALETTE.redSoft,
  "--drive-border": PALETTE.border,
  "--drive-muted": PALETTE.muted,
} as CSSProperties;

function asOptionalString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function Surface({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`rounded-[20px] border border-[var(--drive-border)] bg-[var(--drive-white)] px-5 py-5 shadow-[0_8px_24px_rgba(16,42,67,0.04)] ${className}`}
    >
      {children}
    </section>
  );
}

function DetailItem({ label, value, extra }: { label: string; value: string; extra?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-[14px] border border-[var(--drive-border)] bg-[var(--drive-page)] px-3.5 py-3">
      <p className="text-[11px] font-medium text-[var(--drive-muted)]">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-[var(--drive-navy)]">{value}</p>
      {extra}
    </div>
  );
}

function MetricCard({
  label,
  value,
  emphasize = false,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
}) {
  return (
    <div
      className={
        emphasize
          ? "rounded-[16px] border border-[var(--drive-red)]/15 bg-[var(--drive-red-soft)] px-3.5 py-3.5"
          : "rounded-[16px] border border-[var(--drive-border)] bg-[var(--drive-white)] px-3.5 py-3.5 shadow-[0_4px_14px_rgba(16,42,67,0.03)]"
      }
    >
      <p className="text-[11px] font-medium text-[var(--drive-muted)]">{label}</p>
      <p
        className={
          emphasize
            ? "mt-1.5 text-2xl font-semibold tabular-nums text-[var(--drive-red)]"
            : "mt-1.5 text-2xl font-semibold tabular-nums text-[var(--drive-blue)]"
        }
      >
        {value}
      </p>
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
  const applicationMethod =
    PLACEMENT_APPLICATION_METHOD_LABELS[
      String(drive.application_method ?? "ISSM") as PlacementApplicationMethod
    ] ?? "ISSM Application";
  const jdSource = String(drive.jd_source ?? "TYPED");
  const next = deriveDriveAttention(status, counts, signals);
  const jobDescription = asOptionalString(drive.job_description);
  const driveEnd = formatDriveDateTime(asOptionalString(drive.drive_end_at), timeZone);

  const metrics = counts
    ? [
        { label: "Eligible", value: counts.eligible, emphasize: counts.eligible > 0 },
        { label: "Registered", value: counts.registered },
        { label: "Present", value: counts.present },
        { label: "Final selected", value: counts.finalSelected },
        { label: "Offers issued", value: counts.offersIssued },
        { label: "Accepted", value: counts.accepted },
        { label: "Joined", value: counts.joined },
        { label: "Awaiting joining", value: counts.awaitingJoining, emphasize: counts.awaitingJoining > 0 },
      ]
    : [];

  return (
    <div className="space-y-5 text-[var(--drive-navy)]" style={paletteStyle}>
      <Surface>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--drive-blue)]">Requirement details</h3>
            <p className="mt-1 text-xs text-[var(--drive-muted)]">
              How this drive is set up for applications.
            </p>
          </div>
          {jdSource === "PDF" && asOptionalString(drive.jd_pdf_storage_path) ? (
            <ViewPlacementJdPdfButton driveId={driveId} mode="staff" label="View JD PDF" />
          ) : null}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <DetailItem label="Employment" value={employment} />
          <DetailItem label="Application" value={applicationMethod} />
          <DetailItem label="Application audience" value={audience} />
        </div>

        {String(drive.application_method) === "COMPANY_FORM" &&
        asOptionalString(drive.company_application_url) ? (
          <a
            href={String(drive.company_application_url)}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex text-sm font-medium text-[var(--drive-blue)] underline"
          >
            Open company form
          </a>
        ) : null}

        {jobDescription ? (
          <div className="mt-4 rounded-[14px] border border-[var(--drive-border)] bg-[var(--drive-page)] px-3.5 py-3">
            <p className="text-[11px] font-medium text-[var(--drive-muted)]">Job Description</p>
            <p className="mt-1.5 whitespace-pre-line text-sm text-[var(--drive-navy)]">{jobDescription}</p>
          </div>
        ) : null}
      </Surface>

      {counts ? (
        <Surface>
          <h3 className="text-sm font-semibold text-[var(--drive-blue)]">Drive pipeline</h3>
          <p className="mt-1 text-xs text-[var(--drive-muted)]">
            Student progress on this requirement, from candidates through joining.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {metrics.map((item) => (
              <MetricCard
                key={item.label}
                label={item.label}
                value={item.value}
                emphasize={item.emphasize}
              />
            ))}
          </div>
        </Surface>
      ) : null}

      {currentRound ? (
        <Surface>
          <h3 className="text-sm font-semibold text-[var(--drive-blue)]">Latest round</h3>
          <p className="mt-2 text-sm text-[var(--drive-navy)]">
            {currentRound.name}
            <span className="text-[var(--drive-muted)]"> · {currentRound.status}</span>
          </p>
        </Surface>
      ) : null}

      {next ? (
        <section className="relative overflow-hidden rounded-[20px] bg-[var(--drive-navy)] px-5 py-5 text-[var(--drive-white)] sm:px-6">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-2/5 bg-[radial-gradient(circle_at_70%_40%,rgba(234,242,248,0.18),transparent_62%)]"
          />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--drive-blue-soft)]">Operations</p>
              <h3 className="mt-1 text-lg font-semibold tracking-tight">{next.title}</h3>
              <p className="mt-1 text-sm text-[var(--drive-blue-soft)]">{next.detail}</p>
            </div>
            <Button
              asChild
              className="h-10 rounded-full bg-[var(--drive-red)] px-5 text-sm font-semibold text-white hover:bg-[var(--drive-red)]/90"
            >
              <Link href={driveWorkspaceHref(driveId, next.href, basePath)}>{next.cta}</Link>
            </Button>
          </div>
        </section>
      ) : null}

      {String(drive.status) === "CANCELLED" ? (
        <Surface>
          <p className="text-sm text-[var(--drive-navy)]">
            Cancellation reason: {asOptionalString(drive.cancellation_reason) || "—"}
          </p>
        </Surface>
      ) : null}

      <p className="px-1 text-xs text-[var(--drive-muted)]">Drive end {driveEnd}</p>
    </div>
  );
}
