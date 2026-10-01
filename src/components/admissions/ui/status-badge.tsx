import { cn } from "@/lib/utils";
import { labelAdmissionStatus } from "@/lib/admissions/status-labels";

export type AdmissionsStatusTone = "neutral" | "info" | "success" | "warning" | "danger";

const TONE_CLASS: Record<AdmissionsStatusTone, string> = {
  neutral: "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-navy)]",
  info: "border-[var(--issm-blue)]/30 bg-[var(--issm-blue)]/8 text-[var(--issm-blue)]",
  success: "border-[var(--issm-green)]/35 bg-[var(--issm-green)]/10 text-[var(--issm-green)]",
  warning: "border-[var(--issm-amber)]/40 bg-[var(--issm-amber)]/10 text-[var(--issm-amber)]",
  danger: "border-[var(--issm-danger)]/35 bg-[var(--issm-danger)]/10 text-[var(--issm-danger)]",
};

export function AdmissionsStatusBadge({
  label,
  tone = "neutral",
  className,
  /** When set with canonical backend value, prefer operator-facing label map. */
  domain,
  value,
}: {
  label?: string;
  tone?: AdmissionsStatusTone;
  className?: string;
  domain?:
    | "lead"
    | "application"
    | "offer"
    | "selection"
    | "confirmation"
    | "handover"
    | "document"
    | "interview";
  value?: string | null;
}) {
  const display =
    domain && value
      ? labelAdmissionStatus(domain, value)
      : (label ?? (domain ? labelAdmissionStatus(domain, value) : "—"));
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide",
        TONE_CLASS[tone],
        className,
      )}
    >
      {display}
    </span>
  );
}

export function toneForLeadStatus(status: string): AdmissionsStatusTone {
  switch (status) {
    case "NEW":
      return "info";
    case "CONTACTED":
    case "FOLLOW_UP":
      return "warning";
    case "QUALIFIED":
      return "success";
    case "CONVERTED":
      return "success";
    case "DISQUALIFIED":
    case "CLOSED":
      return "danger";
    default:
      return "neutral";
  }
}

export function toneForApplicationStatus(status: string): AdmissionsStatusTone {
  switch (status) {
    case "DRAFT":
      return "neutral";
    case "SUBMITTED":
    case "UNDER_REVIEW":
      return "info";
    case "CANCELLED":
      return "danger";
    default:
      return "neutral";
  }
}

export function toneForOfferStatus(status: string): AdmissionsStatusTone {
  switch (status) {
    case "DRAFT":
      return "neutral";
    case "ISSUED":
      return "info";
    case "ACCEPTED":
      return "success";
    case "DECLINED":
    case "WITHDRAWN":
      return "danger";
    case "EXPIRED":
      return "warning";
    default:
      return "neutral";
  }
}

export function toneForInterviewStatus(status: string): AdmissionsStatusTone {
  switch (status) {
    case "SCHEDULED":
      return "info";
    case "IN_PROGRESS":
      return "warning";
    case "COMPLETED":
      return "success";
    case "CANCELLED":
    case "NO_SHOW":
      return "danger";
    default:
      return "neutral";
  }
}

export function toneForConfirmationStatus(status: string): AdmissionsStatusTone {
  switch (status) {
    case "CONFIRMED":
      return "success";
    case "CANCELLED":
      return "danger";
    case "READY":
      return "info";
    default:
      return "neutral";
  }
}

export function toneForHandoverStatus(status: string | null | undefined): AdmissionsStatusTone {
  switch (status) {
    case "COMPLETED":
      return "success";
    case "PENDING":
      return "info";
    case "FAILED":
      return "danger";
    case "NEEDS_RETRY":
    case "NEEDS_REVIEW":
      return "warning";
    default:
      return "neutral";
  }
}
