import { mapIntakeResultToPublicStatus } from "@/lib/admissions/integration-hub-catalog";
import type {
  VendorFacingMilestone,
  VendorPortalSafeStatus,
  VendorSubmitOutcome,
} from "@/types/vendor-portal";

/**
 * Map intake receipt result → vendor-facing submission outcome (no ownership PII).
 */
export function mapIntakeResultToVendorSubmitOutcome(result: string): VendorSubmitOutcome {
  switch (result) {
    case "CREATED":
    case "SUCCESS_BATCH":
      return "ACCEPTED";
    case "DUPLICATE":
      return "DUPLICATE";
    case "AMBIGUOUS_DUPLICATE":
      return "NEEDS_REVIEW";
    case "INVALID":
    case "FAILED":
    case "TEST_EVENT":
      return "REJECTED";
    case "RECEIVED":
    case "PROCESSING":
      return "SUBMITTED";
    default:
      return "SUBMITTED";
  }
}

/** Collapse internal funnel statuses to the two milestones Vendors may see on My Leads. */
export function toVendorFacingMilestone(status: VendorPortalSafeStatus): VendorFacingMilestone {
  if (status === "DUPLICATE") return "DUPLICATE";
  if (status === "ADMITTED") return "ADMISSION_CONFIRMED";
  return "LEAD_SUBMITTED";
}

export function vendorFacingMilestoneLabel(milestone: VendorFacingMilestone): string {
  switch (milestone) {
    case "ADMISSION_CONFIRMED":
      return "Admission Confirmed";
    case "DUPLICATE":
      return "Duplicate";
    default:
      return "Lead Submitted";
  }
}

/** Safe duplicate reason for Vendor UI — never exposes matched owner/counsellor. */
export function vendorDuplicateReasonLabel(input: {
  errorCategory?: string | null;
  errorSummary?: string | null;
}): string {
  const raw = `${input.errorCategory ?? ""} ${input.errorSummary ?? ""}`.toUpperCase();
  if (raw.includes("EMAIL")) return "Existing email";
  if (raw.includes("EXTERNAL") || raw.includes("REFERENCE") || raw.includes("IDEMPOTEN")) {
    return "Existing reference";
  }
  if (raw.includes("MOBILE") || raw.includes("PHONE")) return "Existing mobile";
  return "Existing mobile / email / reference";
}

type MilestoneInput = {
  intakeResult: string | null;
  needsReview?: boolean | null;
  leadStatus?: string | null;
  applicationStatus?: string | null;
  selectionStatus?: string | null;
  confirmationStatus?: string | null;
  hasApplication?: boolean;
};

/**
 * Derive a single vendor-safe status from Admissions source-of-truth fields.
 * Never exposes counsellor notes, assessment/interview internals, or other-vendor ownership.
 */
export function deriveVendorPortalSafeStatus(input: MilestoneInput): VendorPortalSafeStatus {
  const confirmation = (input.confirmationStatus ?? "").toUpperCase();
  if (confirmation === "CONFIRMED") return "ADMITTED";

  const selection = (input.selectionStatus ?? "").toUpperCase();
  if (selection === "SELECTED" || selection === "OFFERED" || selection === "OFFER_ACCEPTED") {
    return "SELECTED";
  }
  if (
    selection === "NOT_SELECTED" ||
    selection === "WITHDRAWN" ||
    selection === "REJECTED"
  ) {
    return "NOT_PROCEEDED";
  }

  const appStatus = (input.applicationStatus ?? "").toUpperCase();
  if (
    appStatus === "SUBMITTED" ||
    appStatus === "UNDER_REVIEW" ||
    appStatus === "IN_REVIEW" ||
    appStatus === "DOCUMENTS_PENDING" ||
    appStatus === "ELIGIBILITY_PENDING" ||
    appStatus === "ASSESSMENT_PENDING" ||
    appStatus === "INTERVIEW_PENDING"
  ) {
    return "APPLICATION_SUBMITTED";
  }
  if (appStatus === "DRAFT" || appStatus === "STARTED" || input.hasApplication) {
    return "APPLICATION_STARTED";
  }

  const lead = (input.leadStatus ?? "").toUpperCase();
  if (lead === "QUALIFIED" || lead === "CONVERTED") return "QUALIFIED";
  if (lead === "CONTACTED" || lead === "FOLLOW_UP") return "CONTACTED";
  if (lead === "NOT_INTERESTED" || lead === "CLOSED") {
    return lead === "CLOSED" ? "CLOSED" : "NOT_PROCEEDED";
  }

  const intake = input.intakeResult ?? "";
  if (input.needsReview || intake === "AMBIGUOUS_DUPLICATE") return "UNDER_REVIEW";
  if (intake === "DUPLICATE") return "DUPLICATE";
  if (intake === "INVALID" || intake === "FAILED") return "CLOSED";
  if (intake === "CREATED" || intake === "SUCCESS_BATCH") return "ACCEPTED";
  if (intake === "RECEIVED" || intake === "PROCESSING") return "SUBMITTED";

  // Fall back through public receipt vocabulary when lead not yet loaded.
  const publicStatus = mapIntakeResultToPublicStatus(intake || "RECEIVED");
  switch (publicStatus) {
    case "NEW_LEAD_CREATED":
      return "ACCEPTED";
    case "MATCHED_EXISTING":
      return "DUPLICATE";
    case "NEEDS_REVIEW":
      return "UNDER_REVIEW";
    case "REJECTED_INVALID":
    case "FAILED":
      return "CLOSED";
    default:
      return "SUBMITTED";
  }
}

export function maskMobile(mobile: string | null | undefined): string | null {
  if (!mobile) return null;
  const digits = mobile.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `****${digits.slice(-4)}`;
}

export function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}
