/**
 * Phase D2 audit coverage inventory.
 * Reflects app-layer writeAuditLog and SQL RPC audit writers that land in audit_logs.
 */

export type AuditCoverageStatus = "AUDITED" | "PARTIALLY_AUDITED" | "NOT_AUDITED";
export type AuditGapSeverity = "HIGH" | "MEDIUM" | "LOW";

export type AuditCoverageItem = {
  domain: "SUPER_ADMIN" | "ADMISSIONS" | "ACADEMICS" | "PLACEMENT";
  mutation: string;
  status: AuditCoverageStatus;
  evidence?: string;
  severityIfMissing: AuditGapSeverity;
};

export const AUDIT_COVERAGE: AuditCoverageItem[] = [
  // Super Admin
  {
    domain: "SUPER_ADMIN",
    mutation: "invite user",
    status: "AUDITED",
    evidence: "PLATFORM_USER_INVITED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "SUPER_ADMIN",
    mutation: "activate/deactivate user",
    status: "AUDITED",
    evidence: "USER_STATUS_CHANGED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "SUPER_ADMIN",
    mutation: "campus assignment/reassignment",
    status: "AUDITED",
    evidence: "USER_CAMPUS_ASSIGNED / USER_CAMPUS_REASSIGNED / USER_CAMPUS_ACCESS_CLOSED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "SUPER_ADMIN",
    mutation: "module access grant/revoke",
    status: "AUDITED",
    evidence: "MODULE_ACCESS_GRANTED / MODULE_ACCESS_REVOKED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "SUPER_ADMIN",
    mutation: "module admin assign/reassign/revoke",
    status: "AUDITED",
    evidence: "MODULE_ADMIN_ASSIGNED / MODULE_ADMIN_REVOKED (RPC)",
    severityIfMissing: "HIGH",
  },
  // Admissions
  {
    domain: "ADMISSIONS",
    mutation: "lead create/update",
    status: "AUDITED",
    evidence: "LEAD_CREATED / LEAD_UPDATED / LEAD_STATUS_CHANGED / LEAD_CONVERTED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ADMISSIONS",
    mutation: "assignment/reassignment",
    status: "AUDITED",
    evidence: "LEAD_ASSIGNED / LEAD_REASSIGNED / LEAD_BULK_ASSIGNED (incl. engine claim)",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ADMISSIONS",
    mutation: "application state",
    status: "AUDITED",
    evidence: "APPLICATION_CREATED / UPDATED / SUBMITTED / CANCELLED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ADMISSIONS",
    mutation: "confirmation",
    status: "AUDITED",
    evidence: "ADMISSION_CONFIRMED / ADMISSION_CONFIRMATION_CANCELLED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ADMISSIONS",
    mutation: "imports",
    status: "AUDITED",
    evidence: "LEAD_IMPORT_CONFIRMED / LEAD_IMPORT_PREVIEWED",
    severityIfMissing: "MEDIUM",
  },
  {
    domain: "ADMISSIONS",
    mutation: "duplicate resolution",
    status: "AUDITED",
    evidence: "LEAD_DUPLICATE_RESOLVED",
    severityIfMissing: "MEDIUM",
  },
  {
    domain: "ADMISSIONS",
    mutation: "handover",
    status: "AUDITED",
    evidence:
      "STUDENT_HANDOVER_REVIEW_RESOLVED + Academics STUDENT_INTAKE_ENROLLED/FAILED (completion owned by Academics)",
    severityIfMissing: "HIGH",
  },
  // Academics
  {
    domain: "ACADEMICS",
    mutation: "student allocation",
    status: "AUDITED",
    evidence: "ENROLMENT_CREATED / STUDENT_INTAKE_ENROLLED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "section allocation",
    status: "AUDITED",
    evidence: "STUDENT_PROGRESSED / ENROLMENT_CLOSED (section_id in before/after)",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "house assignment",
    status: "AUDITED",
    evidence: "STUDENT_HOUSE_ASSIGNED / STUDENT_HOUSE_CLOSED (SQL RPC)",
    severityIfMissing: "MEDIUM",
  },
  {
    domain: "ACADEMICS",
    mutation: "faculty mapping",
    status: "AUDITED",
    evidence: "FACULTY_ASSIGNMENT_CREATED / ENDED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "timetable changes",
    status: "AUDITED",
    evidence: "TIMETABLE_CREATED / UPDATED / PUBLISHED / ARCHIVED / CANCELLED / RESCHEDULED",
    severityIfMissing: "MEDIUM",
  },
  {
    domain: "ACADEMICS",
    mutation: "attendance",
    status: "AUDITED",
    evidence: "ATTENDANCE_*",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "assessment",
    status: "AUDITED",
    evidence: "ASSESSMENT_CREATE / UPDATE / SCHEDULE / RESCHEDULE / COMPLETE / CANCEL (SQL)",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "marks",
    status: "AUDITED",
    evidence: "MARKS_DRAFT_SAVE / SUBMIT / LOCK / PUBLISH / CORRECTION_* (SQL)",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "campus transfer",
    status: "AUDITED",
    evidence: "STUDENT_CAMPUS_TRANSFER_*",
    severityIfMissing: "HIGH",
  },
  // Placement
  {
    domain: "PLACEMENT",
    mutation: "candidate registration",
    status: "AUDITED",
    evidence: "PLACEMENT_DRIVE_REGISTERED / NOT_INTERESTED (SQL) + PLACEMENT_COMPANY_FORM_OPENED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "PLACEMENT",
    mutation: "company",
    status: "AUDITED",
    evidence: "PLACEMENT_COMPANY_*",
    severityIfMissing: "MEDIUM",
  },
  {
    domain: "PLACEMENT",
    mutation: "drive",
    status: "AUDITED",
    evidence: "PLACEMENT_DRIVE_*",
    severityIfMissing: "MEDIUM",
  },
  {
    domain: "PLACEMENT",
    mutation: "applications/registrations",
    status: "AUDITED",
    evidence: "PLACEMENT_DRIVE_REGISTERED / PLACEMENT_COMPANY_FORM_OPENED / selection decisions",
    severityIfMissing: "HIGH",
  },
  {
    domain: "PLACEMENT",
    mutation: "offers",
    status: "AUDITED",
    evidence: "PLACEMENT_OFFER_* (SQL RPC helpers)",
    severityIfMissing: "HIGH",
  },
  {
    domain: "PLACEMENT",
    mutation: "placement status",
    status: "AUDITED",
    evidence: "PLACEMENT_FINAL_SELECTION_* / PLACEMENT_JOINING_* (SQL)",
    severityIfMissing: "MEDIUM",
  },
];

export function highPriorityAuditGaps() {
  return AUDIT_COVERAGE.filter(
    (item) => item.status !== "AUDITED" && item.severityIfMissing === "HIGH",
  );
}

export function mediumPriorityAuditGaps() {
  return AUDIT_COVERAGE.filter(
    (item) => item.status !== "AUDITED" && item.severityIfMissing === "MEDIUM",
  );
}

export function lowPriorityAuditGaps() {
  return AUDIT_COVERAGE.filter(
    (item) => item.status !== "AUDITED" && item.severityIfMissing === "LOW",
  );
}
