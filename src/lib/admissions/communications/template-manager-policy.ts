/**
 * WhatsApp / Email Template Manager V1 — pure policy.
 * No I/O. Meta APPROVED must never be invented without provider confirmation.
 */

export const ADMISSION_TEMPLATE_PRODUCT_CATEGORIES = [
  "ADMISSIONS",
  "STUDENT_REMINDERS",
  "PROGRAMME_UPDATES",
  "PROMOTIONS",
  "EVENTS",
  "STUDENT_COMMUNICATION",
] as const;
export type AdmissionTemplateProductCategory =
  (typeof ADMISSION_TEMPLATE_PRODUCT_CATEGORIES)[number];

export const ADMISSION_TEMPLATE_PRODUCT_CATEGORY_LABELS: Record<
  AdmissionTemplateProductCategory,
  string
> = {
  ADMISSIONS: "Admissions",
  STUDENT_REMINDERS: "Student Reminders",
  PROGRAMME_UPDATES: "Programme Updates",
  PROMOTIONS: "Promotions",
  EVENTS: "Events",
  STUDENT_COMMUNICATION: "Student Communication",
};

export const ADMISSION_TEMPLATE_META_CATEGORIES = [
  "MARKETING",
  "UTILITY",
  "AUTHENTICATION",
] as const;
export type AdmissionTemplateMetaCategory = (typeof ADMISSION_TEMPLATE_META_CATEGORIES)[number];

export const ADMISSION_TEMPLATE_META_CATEGORY_LABELS: Record<
  AdmissionTemplateMetaCategory,
  string
> = {
  MARKETING: "Marketing",
  UTILITY: "Utility",
  AUTHENTICATION: "Authentication",
};

export const ADMISSION_TEMPLATE_META_STATUSES = [
  "DRAFT",
  "PENDING",
  "APPROVED",
  "REJECTED",
  "PAUSED",
] as const;
export type AdmissionTemplateMetaStatus = (typeof ADMISSION_TEMPLATE_META_STATUSES)[number];

export const ADMISSION_TEMPLATE_META_STATUS_LABELS: Record<AdmissionTemplateMetaStatus, string> = {
  DRAFT: "Draft",
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  PAUSED: "Paused",
};

/** Initial language; Tamil and others can be added without schema redesign. */
export const ADMISSION_TEMPLATE_PRIMARY_LANGUAGES = ["en", "ta"] as const;
export type AdmissionTemplatePrimaryLanguage =
  (typeof ADMISSION_TEMPLATE_PRIMARY_LANGUAGES)[number];

export const ADMISSION_TEMPLATE_PRIMARY_LANGUAGE_LABELS: Record<
  AdmissionTemplatePrimaryLanguage,
  string
> = {
  en: "English",
  ta: "Tamil",
};

export function isAdmissionTemplateProductCategory(
  value: unknown,
): value is AdmissionTemplateProductCategory {
  return (
    typeof value === "string" &&
    (ADMISSION_TEMPLATE_PRODUCT_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isAdmissionTemplateMetaCategory(
  value: unknown,
): value is AdmissionTemplateMetaCategory {
  return (
    typeof value === "string" &&
    (ADMISSION_TEMPLATE_META_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isAdmissionTemplateMetaStatus(
  value: unknown,
): value is AdmissionTemplateMetaStatus {
  return (
    typeof value === "string" &&
    (ADMISSION_TEMPLATE_META_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Map Meta Graph `status` / `quality_score` style values into CRM lifecycle.
 * Unknown values stay null — never invent APPROVED.
 */
export function mapMetaGraphTemplateStatus(
  raw: string | null | undefined,
): AdmissionTemplateMetaStatus | null {
  const value = String(raw ?? "")
    .trim()
    .toUpperCase();
  if (!value) return null;
  if (value === "APPROVED" || value === "ACTIVE") return "APPROVED";
  if (value === "PENDING" || value === "IN_APPEAL" || value === "IN_REVIEW") return "PENDING";
  if (value === "REJECTED" || value === "DISABLED") return "REJECTED";
  if (value === "PAUSED") return "PAUSED";
  if (value === "DRAFT") return "DRAFT";
  return null;
}

/** True only when CRM has confirmed Meta approval (synced or staff-confirmed from provider). */
export function isMetaApprovedForSend(metaStatus: string | null | undefined): boolean {
  return String(metaStatus ?? "").trim().toUpperCase() === "APPROVED";
}

/** Marketing templates need separate marketing consent; utility/auth use service consent. */
export function templateRequiresMarketingConsent(
  metaCategory: string | null | undefined,
): boolean {
  return String(metaCategory ?? "").trim().toUpperCase() === "MARKETING";
}

/** Sample student values for staff preview only — never sent to Meta. */
export const ADMISSION_TEMPLATE_SAMPLE_PREVIEW_VARS: Record<string, string> = {
  lead_name: "Priya Sharma",
  applicant_name: "Priya Sharma",
  programme_name: "MBA (General Management)",
  awarding_university_name: "ISSM Business School",
  awarding_university_code: "ISSM",
  intake_name: "July 2026",
  cycle_name: "Admissions 2026",
  application_number: "ISSM-APP-2026-0142",
  offer_number: "ISSM-OFF-2026-0088",
  admission_number: "ISSM-ADM-2026-0061",
  interview_at: "12/06/26, 10:30",
  interview_date: "12/06/26",
  interview_time: "10:30",
  interview_timezone: "Asia/Kolkata",
  interview_mode: "Campus",
  interview_access: "Admissions Office, Block A",
  assessment_at: "10/06/26, 14:00",
  assessment_name: "ISSM MET",
  assessment_url: "https://apply.issm.in/met",
  meeting_link: "https://meet.issm.in/interview-demo",
  missing_documents: "Class 12 mark sheet, Graduation transcript",
  documents_url: "https://apply.issm.in/documents",
  document_name: "Graduation transcript",
  rejection_reason: "Please upload a clearer scan",
  counsellor_name: "Ananya Krishnan",
  institution_name: "ISSM Business School",
  status: "Under review",
  event_type: "Campus visit",
  support_email: "admissions@issm.in",
  fee_deadline: "30/06/26",
  support_phone: "+91 97899 31111",
  class_schedule: "Mon–Fri, 09:30–16:00",
  event_date: "20/06/26",
  event_time: "11:00",
  event_location: "ISSM Campus, Chennai",
};

export function buildTemplatePreviewText(
  body: string | null | undefined,
  vars: Record<string, string | null | undefined> = ADMISSION_TEMPLATE_SAMPLE_PREVIEW_VARS,
): string {
  return String(body ?? "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const value = vars[key];
    return value == null || value === "" ? match : String(value);
  });
}

export function metaStatusBadgeTone(
  status: AdmissionTemplateMetaStatus | null | undefined,
): "success" | "warning" | "danger" | "neutral" {
  switch (status) {
    case "APPROVED":
      return "success";
    case "PENDING":
      return "warning";
    case "REJECTED":
      return "danger";
    case "PAUSED":
    case "DRAFT":
    default:
      return "neutral";
  }
}
