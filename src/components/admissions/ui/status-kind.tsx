import { AdmissionsStatusBadge, type AdmissionsStatusTone } from "./status-badge";

/**
 * Semantic status kinds for CRM presentation.
 * Appearance always includes a text label — never colour alone.
 */
export const ADMISSIONS_STATUS_KINDS = [
  "NEW",
  "PENDING",
  "ACTIVE",
  "QUALIFIED",
  "CONVERTED",
  "COMPLETED",
  "CONFIRMED",
  "REJECTED",
  "FAILED",
  "DISABLED",
] as const;

export type AdmissionsStatusKind = (typeof ADMISSIONS_STATUS_KINDS)[number];

const KIND_META: Record<
  AdmissionsStatusKind,
  { label: string; tone: AdmissionsStatusTone }
> = {
  NEW: { label: "New", tone: "info" },
  PENDING: { label: "Pending", tone: "warning" },
  ACTIVE: { label: "Active", tone: "info" },
  QUALIFIED: { label: "Qualified", tone: "success" },
  CONVERTED: { label: "Converted", tone: "success" },
  COMPLETED: { label: "Completed", tone: "success" },
  CONFIRMED: { label: "Confirmed", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  FAILED: { label: "Failed", tone: "danger" },
  DISABLED: { label: "Disabled", tone: "neutral" },
};

export function toneForStatusKind(kind: AdmissionsStatusKind): AdmissionsStatusTone {
  return KIND_META[kind].tone;
}

export function labelForStatusKind(kind: AdmissionsStatusKind): string {
  return KIND_META[kind].label;
}

export function AdmissionsStatusKindBadge({
  kind,
  className,
}: {
  kind: AdmissionsStatusKind;
  className?: string;
}) {
  const meta = KIND_META[kind];
  return <AdmissionsStatusBadge label={meta.label} tone={meta.tone} className={className} />;
}
