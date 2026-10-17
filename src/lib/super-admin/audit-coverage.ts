/**
 * Phase D audit coverage inventory — exposes what ISSM already records.
 * Does not add instrumentation. Gaps become the future hardening backlog.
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
    status: "PARTIALLY_AUDITED",
    evidence: "source/discussion events; not every field update",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ADMISSIONS",
    mutation: "assignment/reassignment",
    status: "PARTIALLY_AUDITED",
    evidence: "ADMISSIONS_STAFF_ASSIGNED / role events",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ADMISSIONS",
    mutation: "application state",
    status: "PARTIALLY_AUDITED",
    evidence: "invitation/document/MET events; not full state machine",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ADMISSIONS",
    mutation: "confirmation",
    status: "NOT_AUDITED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ADMISSIONS",
    mutation: "imports",
    status: "AUDITED",
    evidence: "LEAD_IMPORT_CONFIRMED / IMPORT_*",
    severityIfMissing: "MEDIUM",
  },
  {
    domain: "ADMISSIONS",
    mutation: "duplicate resolution",
    status: "NOT_AUDITED",
    severityIfMissing: "MEDIUM",
  },
  {
    domain: "ADMISSIONS",
    mutation: "handover",
    status: "PARTIALLY_AUDITED",
    evidence: "STUDENT_HANDOVER_REVIEW_RESOLVED / STUDENT_INTAKE_*",
    severityIfMissing: "HIGH",
  },
  // Academics
  {
    domain: "ACADEMICS",
    mutation: "student allocation",
    status: "PARTIALLY_AUDITED",
    evidence: "ENROLMENT_CREATED / STUDENT_INTAKE_ENROLLED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "section allocation",
    status: "PARTIALLY_AUDITED",
    evidence: "enrolment/progress events",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "house assignment",
    status: "PARTIALLY_AUDITED",
    evidence: "SQL house assignment RPCs write audit_logs",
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
    evidence: "TIMETABLE_CREATED / UPDATED / ARCHIVED",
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
    status: "PARTIALLY_AUDITED",
    evidence: "CREATE/SCHEDULE/COMPLETE/CANCEL — generic action codes",
    severityIfMissing: "HIGH",
  },
  {
    domain: "ACADEMICS",
    mutation: "marks",
    status: "NOT_AUDITED",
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
    status: "NOT_AUDITED",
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
    status: "NOT_AUDITED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "PLACEMENT",
    mutation: "offers",
    status: "NOT_AUDITED",
    severityIfMissing: "HIGH",
  },
  {
    domain: "PLACEMENT",
    mutation: "placement status",
    status: "NOT_AUDITED",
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
