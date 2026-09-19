import { cn } from "@/lib/utils";
import {
  PLACEMENT_ASSESSMENT_STATUS_LABELS,
  PLACEMENT_DRIVE_STATUS_LABELS,
  PLACEMENT_SELECTION_STAGE_STATUS_LABELS,
  type PlacementAssessmentStatus,
  type PlacementDriveStatus,
  type PlacementSelectionStageStatus,
} from "@/types/placement";

type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const TONE_CLASS: Record<Tone, string> = {
  neutral: "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-navy)]",
  info: "border-[var(--issm-brand)]/30 bg-[var(--issm-brand)]/10 text-[var(--issm-brand-dark)]",
  success: "border-[var(--issm-green)]/35 bg-[var(--issm-green)]/10 text-[var(--issm-navy)]",
  warning: "border-amber-500/35 bg-amber-500/10 text-[var(--issm-navy)]",
  danger: "border-[var(--issm-danger)]/35 bg-[var(--issm-danger)]/10 text-[var(--issm-danger)]",
};

function driveTone(status: string): Tone {
  switch (status) {
    case "OPEN":
    case "IN_PROGRESS":
      return "info";
    case "COMPLETED":
      return "success";
    case "REGISTRATION_CLOSED":
      return "warning";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

function assessmentTone(status: string): Tone {
  switch (status) {
    case "SCHEDULED":
    case "RESULTS_DRAFT":
      return "info";
    case "RESULTS_PUBLISHED":
    case "COMPLETED":
      return "success";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

function selectionTone(status: string): Tone {
  switch (status) {
    case "OPEN":
    case "RESULTS_DRAFT":
      return "info";
    case "RESULTS_PUBLISHED":
    case "CLOSED":
      return "success";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

export function PlacementStatusBadge({
  label,
  tone = "neutral",
  className,
}: {
  label: string;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center rounded-md border px-2 py-0.5 text-xs font-medium",
        TONE_CLASS[tone],
        className,
      )}
    >
      {label}
    </span>
  );
}

export function PlacementDriveStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_DRIVE_STATUS_LABELS[status as PlacementDriveStatus] ?? status.replaceAll("_", " ");
  return <PlacementStatusBadge label={label} tone={driveTone(status)} className={className} />;
}

export function PlacementAssessmentStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_ASSESSMENT_STATUS_LABELS[status as PlacementAssessmentStatus] ??
    status.replaceAll("_", " ");
  return (
    <PlacementStatusBadge label={label} tone={assessmentTone(status)} className={className} />
  );
}

export function PlacementSelectionStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_SELECTION_STAGE_STATUS_LABELS[status as PlacementSelectionStageStatus] ??
    status.replaceAll("_", " ");
  return (
    <PlacementStatusBadge label={label} tone={selectionTone(status)} className={className} />
  );
}
