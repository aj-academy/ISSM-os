import { cn } from "@/lib/utils";
import {
  PLACEMENT_APPLICATION_AUDIENCE_LABELS,
  PLACEMENT_APPLICATION_METHOD_LABELS,
  PLACEMENT_ASSESSMENT_OUTCOME_LABELS,
  PLACEMENT_ASSESSMENT_STATUS_LABELS,
  PLACEMENT_ATTENDANCE_STATUS_LABELS,
  PLACEMENT_COMPANY_STATUS_LABELS,
  PLACEMENT_DRIVE_STATUS_LABELS,
  PLACEMENT_FINAL_SELECTION_RESULT_STATUS_LABELS,
  PLACEMENT_FINAL_SELECTION_STATUS_LABELS,
  PLACEMENT_JOINING_STATUS_LABELS,
  PLACEMENT_OFFER_STATUS_LABELS,
  PLACEMENT_INTERVIEW_APPOINTMENT_STATUS_LABELS,
  PLACEMENT_INTERVIEW_RECOMMENDATION_LABELS,
  PLACEMENT_INTERVIEW_SESSION_STATUS_LABELS,
  PLACEMENT_REGISTRATION_STATUS_LABELS,
  PLACEMENT_SELECTION_DECISION_LABELS,
  PLACEMENT_SELECTION_STAGE_STATUS_LABELS,
  type PlacementApplicationAudience,
  type PlacementApplicationMethod,
  type PlacementAssessmentOutcome,
  type PlacementAssessmentStatus,
  type PlacementAttendanceStatus,
  type PlacementCompanyStatus,
  type PlacementDriveStatus,
  type PlacementFinalSelectionResultStatus,
  type PlacementFinalSelectionStatus,
  type PlacementJoiningStatus,
  type PlacementOfferStatus,
  type PlacementInterviewAppointmentStatus,
  type PlacementInterviewRecommendation,
  type PlacementInterviewSessionStatus,
  type PlacementRegistrationStatus,
  type PlacementSelectionDecisionValue,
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
    case "IN_PROGRESS":
      return "info";
    case "OPEN":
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

function attendanceTone(status: string): Tone {
  switch (status) {
    case "PRESENT":
      return "success";
    case "ABSENT":
      return "danger";
    default:
      return "neutral";
  }
}

function assessmentOutcomeTone(outcome: string): Tone {
  switch (outcome) {
    case "QUALIFIED":
      return "success";
    case "NOT_QUALIFIED":
      return "warning";
    case "ABSENT":
      return "danger";
    case "RESULT_PENDING":
      return "info";
    default:
      return "neutral";
  }
}

function registrationTone(status: string): Tone {
  switch (status) {
    case "REGISTERED":
      return "success";
    case "NOT_INTERESTED":
      return "warning";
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
        "inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium leading-tight",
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
  if (status === "OPEN") {
    return (
      <PlacementStatusBadge
        label={label}
        className={cn(
          "border-[#E31E24]/25 bg-[#FDEBEC] font-semibold uppercase tracking-wide text-[#E31E24]",
          className,
        )}
      />
    );
  }
  return <PlacementStatusBadge label={label} tone={driveTone(status)} className={className} />;
}

export function PlacementCompanyStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_COMPANY_STATUS_LABELS[status as PlacementCompanyStatus] ??
    status.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={label}
      tone={status === "ACTIVE" ? "success" : "neutral"}
      className={className}
    />
  );
}

/** Application audience — visually distinct from drive status OPEN. */
export function PlacementAudienceBadge({
  audience,
  className,
}: {
  audience: string;
  className?: string;
}) {
  const label =
    PLACEMENT_APPLICATION_AUDIENCE_LABELS[audience as PlacementApplicationAudience] ??
    audience.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={label}
      tone={audience === "OPEN" ? "info" : "neutral"}
      className={className}
    />
  );
}

export function PlacementApplicationMethodBadge({
  method,
  className,
}: {
  method: string;
  className?: string;
}) {
  const label =
    PLACEMENT_APPLICATION_METHOD_LABELS[method as PlacementApplicationMethod] ??
    method.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={method === "COMPANY_FORM" ? "Company Form" : label}
      tone="neutral"
      className={className}
    />
  );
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

export function PlacementAttendanceStatusBadge({
  status,
  className,
}: {
  status: string | null | undefined;
  className?: string;
}) {
  if (!status) {
    return <PlacementStatusBadge label="Not marked" tone="neutral" className={className} />;
  }
  const label =
    PLACEMENT_ATTENDANCE_STATUS_LABELS[status as PlacementAttendanceStatus] ??
    status.replaceAll("_", " ");
  return <PlacementStatusBadge label={label} tone={attendanceTone(status)} className={className} />;
}

export function PlacementAssessmentOutcomeBadge({
  outcome,
  className,
}: {
  outcome: string;
  className?: string;
}) {
  const label =
    PLACEMENT_ASSESSMENT_OUTCOME_LABELS[outcome as PlacementAssessmentOutcome] ??
    outcome.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={label}
      tone={assessmentOutcomeTone(outcome)}
      className={className}
    />
  );
}

export function PlacementRegistrationStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_REGISTRATION_STATUS_LABELS[status as PlacementRegistrationStatus] ??
    status.replaceAll("_", " ");
  return (
    <PlacementStatusBadge label={label} tone={registrationTone(status)} className={className} />
  );
}

function selectionDecisionTone(decision: string): Tone {
  switch (decision) {
    case "PROGRESSED":
      return "success";
    case "NOT_PROGRESSED":
    case "WITHDRAWN":
      return "warning";
    case "ABSENT":
      return "danger";
    case "ON_HOLD":
    case "PENDING":
      return "info";
    default:
      return "neutral";
  }
}

export function PlacementSelectionDecisionBadge({
  decision,
  label,
  className,
}: {
  decision: string;
  label?: string;
  className?: string;
}) {
  const resolved =
    label ??
    PLACEMENT_SELECTION_DECISION_LABELS[decision as PlacementSelectionDecisionValue] ??
    decision.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={resolved}
      tone={selectionDecisionTone(decision)}
      className={className}
    />
  );
}

function interviewSessionTone(status: string): Tone {
  switch (status) {
    case "SCHEDULED":
      return "info";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

function interviewAppointmentTone(status: string): Tone {
  switch (status) {
    case "SCHEDULED":
      return "info";
    case "COMPLETED":
      return "success";
    case "NO_SHOW":
    case "CANCELLED":
      return "danger";
    case "SUPERSEDED":
      return "warning";
    default:
      return "neutral";
  }
}

function interviewRecommendationTone(value: string): Tone {
  switch (value) {
    case "RECOMMEND_PROGRESS":
      return "success";
    case "RECOMMEND_NOT_PROGRESS":
      return "danger";
    case "HOLD":
      return "warning";
    default:
      return "neutral";
  }
}

export function PlacementInterviewSessionStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_INTERVIEW_SESSION_STATUS_LABELS[status as PlacementInterviewSessionStatus] ??
    status.replaceAll("_", " ");
  return (
    <PlacementStatusBadge label={label} tone={interviewSessionTone(status)} className={className} />
  );
}

export function PlacementInterviewAppointmentStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_INTERVIEW_APPOINTMENT_STATUS_LABELS[status as PlacementInterviewAppointmentStatus] ??
    status.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={label}
      tone={interviewAppointmentTone(status)}
      className={className}
    />
  );
}

export function PlacementInterviewRecommendationBadge({
  recommendation,
  className,
}: {
  recommendation: string;
  className?: string;
}) {
  const label =
    PLACEMENT_INTERVIEW_RECOMMENDATION_LABELS[recommendation as PlacementInterviewRecommendation] ??
    recommendation.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={label}
      tone={interviewRecommendationTone(recommendation)}
      className={className}
    />
  );
}

function finalSelectionHeaderTone(status: string): Tone {
  switch (status) {
    case "RESULTS_DRAFT":
      return "info";
    case "PUBLISHED":
    case "CLOSED":
      return "success";
    default:
      return "neutral";
  }
}

function finalSelectionResultTone(status: string): Tone {
  switch (status) {
    case "SELECTED":
      return "success";
    case "WAITLISTED":
      return "info";
    case "NOT_SELECTED":
      return "warning";
    case "WITHDRAWN":
      return "danger";
    case "NOT_DECIDED":
      return "neutral";
    default:
      return "neutral";
  }
}

export function PlacementFinalSelectionStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_FINAL_SELECTION_STATUS_LABELS[status as PlacementFinalSelectionStatus] ??
    status.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={label}
      tone={finalSelectionHeaderTone(status)}
      className={className}
    />
  );
}

export function PlacementFinalSelectionResultBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  if (status === "NOT_DECIDED") {
    return <PlacementStatusBadge label="Pending" tone="neutral" className={className} />;
  }
  const label =
    PLACEMENT_FINAL_SELECTION_RESULT_STATUS_LABELS[
      status as PlacementFinalSelectionResultStatus
    ] ?? status.replaceAll("_", " ");
  return (
    <PlacementStatusBadge
      label={label}
      tone={finalSelectionResultTone(status)}
      className={className}
    />
  );
}

function offerTone(status: string): Tone {
  switch (status) {
    case "DRAFT":
    case "READY_TO_PUBLISH":
      return "info";
    case "PUBLISHED":
    case "ACCEPTED":
      return "success";
    case "DECLINED":
    case "EXPIRED":
      return "warning";
    case "WITHDRAWN":
      return "danger";
    default:
      return "neutral";
  }
}

export function PlacementOfferStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_OFFER_STATUS_LABELS[status as PlacementOfferStatus] ??
    status.replaceAll("_", " ");
  return <PlacementStatusBadge label={label} tone={offerTone(status)} className={className} />;
}

function joiningTone(status: string): Tone {
  switch (status) {
    case "AWAITING_JOINING":
      return "info";
    case "JOINED":
      return "success";
    case "NOT_JOINED":
      return "warning";
    default:
      return "neutral";
  }
}

export function PlacementJoiningStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const label =
    PLACEMENT_JOINING_STATUS_LABELS[status as PlacementJoiningStatus] ??
    status.replaceAll("_", " ");
  return <PlacementStatusBadge label={label} tone={joiningTone(status)} className={className} />;
}
