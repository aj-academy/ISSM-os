import Link from "next/link";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatDriveDateTime } from "@/lib/placement/drive-lifecycle";
import { driveWorkspaceHref } from "@/lib/placement/drive-workspace-nav";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import {
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_WORK_MODE_LABELS,
  type PlacementEmploymentType,
  type PlacementWorkMode,
} from "@/types/placement";

type DriveLike = Record<string, unknown>;

function companyLabel(drive: DriveLike) {
  const nested = drive.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  if (rec && typeof rec === "object") {
    if (rec.company_code && rec.company_name) {
      return `${String(rec.company_code)} — ${String(rec.company_name)}`;
    }
    if (rec.company_name) return String(rec.company_name);
  }
  return "—";
}

function asOptionalString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="mt-1 text-sm text-[var(--issm-navy)]">{value}</p>
    </div>
  );
}

const OPS = [
  {
    key: "eligibility" as const,
    title: "Eligibility",
    description: "Rules and eligible student snapshot",
  },
  {
    key: "registrations" as const,
    title: "Registrations",
    description: "Registered and not-interested responses",
  },
  {
    key: "attendance" as const,
    title: "Attendance",
    description: "Present / absent marking for drive day",
  },
  {
    key: "assessments" as const,
    title: "Assessments",
    description: "Assessment rounds, participants, and results",
  },
  {
    key: "selection-stages" as const,
    title: "Selection Stages",
    description: "Shortlist, GD, and stage decisions",
  },
];

export function DriveOverview({
  drive,
  driveId,
  timeZone = null,
  basePath = PLACEMENTS_DRIVES,
}: {
  drive: DriveLike;
  driveId: string;
  timeZone?: string | null;
  basePath?: string;
}) {
  const employment =
    PLACEMENT_EMPLOYMENT_TYPE_LABELS[
      String(drive.employment_type) as PlacementEmploymentType
    ] ?? String(drive.employment_type ?? "—");
  const workMode =
    PLACEMENT_WORK_MODE_LABELS[String(drive.work_mode) as PlacementWorkMode] ??
    String(drive.work_mode ?? "—");

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="text-base">Drive details</CardTitle>
            <CardDescription>Current drive information from Placement Drive Master.</CardDescription>
          </div>
          <PlacementDriveStatusBadge status={String(drive.status ?? "")} />
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Detail label="Company" value={companyLabel(drive)} />
          <Detail label="Drive code" value={String(drive.drive_code ?? "—")} />
          <Detail label="Title" value={String(drive.title ?? "—")} />
          <Detail label="Job role" value={String(drive.job_role ?? "—")} />
          <Detail label="Employment type" value={employment} />
          <Detail label="Work mode" value={workMode} />
          <Detail label="Location" value={String(drive.job_location ?? "—")} />
          <Detail
            label="CTC"
            value={
              drive.ctc_min == null && drive.ctc_max == null
                ? "—"
                : `${drive.ctc_min == null ? "—" : String(drive.ctc_min)} – ${
                    drive.ctc_max == null ? "—" : String(drive.ctc_max)
                  } ${String(drive.ctc_currency ?? "INR")}`
            }
          />
          <Detail
            label="Registration opens"
            value={formatDriveDateTime(asOptionalString(drive.registration_opens_at), timeZone)}
          />
          <Detail
            label="Registration deadline"
            value={formatDriveDateTime(asOptionalString(drive.registration_deadline), timeZone)}
          />
          <Detail
            label="Drive start"
            value={formatDriveDateTime(asOptionalString(drive.drive_start_at), timeZone)}
          />
          <Detail
            label="Drive end"
            value={formatDriveDateTime(asOptionalString(drive.drive_end_at), timeZone)}
          />
          {String(drive.status) === "CANCELLED" ? (
            <div className="sm:col-span-2">
              <Detail
                label="Cancellation reason"
                value={asOptionalString(drive.cancellation_reason) || "—"}
              />
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div>
        <h3 className="mb-3 text-sm font-semibold text-[var(--issm-navy)]">Operational progress</h3>
        <p className="mb-4 text-sm text-[var(--issm-muted)]">
          Open each area from this drive workspace. Counts and detailed workflows stay on those
          pages.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {OPS.map((item) => (
            <Card key={item.key}>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{item.title}</CardTitle>
                <CardDescription>{item.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  href={driveWorkspaceHref(driveId, item.key, basePath)}
                  className="text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
                >
                  Open {item.title} →
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
