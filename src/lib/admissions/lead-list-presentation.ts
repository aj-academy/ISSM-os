import type { AdmissionLeadCallOutcome, AdmissionLeadListItem } from "@/types/admissions";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  admissionLeadSourceLabel,
} from "@/types/admissions";
import type { AdmissionsStatusTone } from "@/components/admissions/ui/status-badge";

export type LeadListJourneyView = {
  label: string;
  href: string | null;
  tone: AdmissionsStatusTone;
  /** Call outcome code when Journey is showing a logged call result. */
  callOutcome?: AdmissionLeadCallOutcome | null;
};

export function toneForLeadCallOutcome(outcome: AdmissionLeadCallOutcome): AdmissionsStatusTone {
  switch (outcome) {
    case "INTERESTED":
    case "CONNECTED":
      return "success";
    case "CALLBACK_REQUESTED":
    case "FOLLOW_UP_REQUIRED":
    case "VOICEMAIL":
    case "BUSY":
    case "NO_ANSWER":
    case "CALL_DISCONNECTED":
    case "SWITCH_OFF":
      return "warning";
    case "NOT_INTERESTED":
    case "WRONG_NUMBER":
      return "danger";
    default:
      return "info";
  }
}

/**
 * Compact journey label for the Leads list from fields already on the lead row.
 * Converted leads keep Application/Started; otherwise show latest call outcome when logged.
 */
export function leadListJourney(
  lead: Pick<
    AdmissionLeadListItem,
    "converted_application_id" | "status" | "last_call_outcome"
  >,
): LeadListJourneyView {
  if (lead.converted_application_id) {
    return {
      label: lead.status === "CONVERTED" ? "Application" : "Started",
      href: `/admissions/applications/${lead.converted_application_id}`,
      tone: "success",
    };
  }
  const outcome = lead.last_call_outcome;
  if (outcome && outcome in ADMISSION_LEAD_CALL_OUTCOME_LABELS) {
    return {
      label: ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome as AdmissionLeadCallOutcome],
      href: null,
      tone: toneForLeadCallOutcome(outcome as AdmissionLeadCallOutcome),
      callOutcome: outcome as AdmissionLeadCallOutcome,
    };
  }
  return { label: "Not Applied", href: null, tone: "neutral" };
}

export type LeadListSourceExtras = {
  additionalCount: number;
  additionalLabels: string[];
};

const IMPORT_OR_CHANNEL_LABELS = new Set([
  "excel import",
  "csv import",
  "bulk import",
  "manual entry",
  "manual import",
  "—",
]);

function isUsableSourceDisplayName(value: string, methodLabel: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /^other$/i.test(trimmed)) return false;
  if (IMPORT_OR_CHANNEL_LABELS.has(trimmed.toLowerCase())) return false;
  if (methodLabel && trimmed.toLowerCase() === methodLabel.toLowerCase()) return false;
  return true;
}

/**
 * Single Source badge for Lead Desk list/cards.
 * Prefer the import/catalogue source name the user chose; creation channel is fallback only.
 */
export function leadListSourceName(
  lead: Pick<
    AdmissionLeadListItem,
    | "source"
    | "source_vendor_label"
    | "creation_method_label"
    | "creation_method_code"
    | "primary_source_name"
  >,
): string {
  const code = (lead.creation_method_code ?? "").trim().toUpperCase();
  const method = (lead.creation_method_label ?? "").trim();
  const primaryName = (lead.primary_source_name ?? "").trim();
  const vendor = (lead.source_vendor_label ?? "").trim();
  const sourceCode = (lead.source ?? "").trim().toUpperCase();
  const catalogue = admissionLeadSourceLabel(lead.source);
  const blob = `${primaryName} ${vendor} ${method} ${catalogue} ${sourceCode}`.toLowerCase();

  if (code === "WEBSITE" || sourceCode === "WEBSITE" || blob.includes("website")) {
    if (
      method.toLowerCase().includes("issm") ||
      vendor.toLowerCase().includes("issm") ||
      primaryName.toLowerCase().includes("issm")
    ) {
      return "ISSM Website";
    }
    return primaryName || vendor || method || "Website";
  }

  for (const candidate of [primaryName, vendor, catalogue]) {
    if (isUsableSourceDisplayName(candidate, method)) {
      if (sourceCode === "MANUAL_IMPORT" && candidate === catalogue) continue;
      return candidate;
    }
  }

  if (
    sourceCode &&
    sourceCode !== "MANUAL_IMPORT" &&
    sourceCode !== "OTHER" &&
    catalogue &&
    catalogue !== "—"
  ) {
    return catalogue;
  }

  if (code && code !== "MANUAL_ENTRY" && code !== "UNKNOWN" && method) {
    return method;
  }

  return "Manual Entry";
}

export function formatLeadListSource(
  primaryLabel: string,
  extras?: LeadListSourceExtras | null,
): { primary: string; badge: string | null; title: string } {
  const additional = extras?.additionalLabels ?? [];
  const count = extras?.additionalCount ?? additional.length;
  if (count <= 0) {
    return { primary: primaryLabel, badge: null, title: primaryLabel };
  }
  return {
    primary: primaryLabel,
    badge: `+${count}`,
    title: `Also received from: ${additional.join(", ") || `${count} other source(s)`}`,
  };
}
