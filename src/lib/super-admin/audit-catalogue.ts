/**
 * Management-facing audit categories and known event catalogues.
 * Derived from actual writers (writeAuditLog + campus RPCs), not invented fields.
 */

import { PLATFORM_AUDIT_ACTIONS } from "@/lib/super-admin/kpi-definitions";

export const AUDIT_CATEGORIES = [
  "ALL",
  "SUPER_ADMIN",
  "ADMISSIONS",
  "ACADEMICS",
  "PLACEMENT",
  "CAMPUS",
  "SYSTEM",
] as const;

export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export type AuditCategoryLabel =
  | "All"
  | "Super Admin"
  | "Admissions"
  | "Academics"
  | "Placement"
  | "Campus / Organization"
  | "System";

export const AUDIT_CATEGORY_LABEL: Record<Exclude<AuditCategory, "ALL">, AuditCategoryLabel> = {
  SUPER_ADMIN: "Super Admin",
  ADMISSIONS: "Admissions",
  ACADEMICS: "Academics",
  PLACEMENT: "Placement",
  CAMPUS: "Campus / Organization",
  SYSTEM: "System",
};

/** Campus / organization events written by SQL RPCs into audit_logs. */
export const CAMPUS_AUDIT_ACTIONS = [
  "USER_CAMPUS_ASSIGNED",
  "USER_CAMPUS_REASSIGNED",
  "USER_CAMPUS_ACCESS_CLOSED",
  "CAMPUS_UPDATED",
  "CAMPUS_STATUS_CHANGED",
  "STUDENT_CAMPUS_TRANSFER_REQUESTED",
  "STUDENT_CAMPUS_TRANSFER_COMPLETED",
  "STUDENT_CAMPUS_TRANSFER_CANCELLED",
] as const;

export const SYSTEM_AUDIT_ACTIONS = [
  "AUTH_LOGIN",
  "AUTH_LOGOUT",
  "EMAIL_POLICY_CHANGED",
  "EMAIL_RETRY_REQUESTED",
  "EMAIL_DELIVERY_ADMIN_ACTION",
  "NOTIFICATION_EVENT_CREATED",
  "IMPORT_CREATED",
  "IMPORT_CONFIRMED",
] as const;

/** Explicit Admissions event codes known to write to audit_logs. */
export const ADMISSIONS_AUDIT_ACTIONS = [
  "ADMISSIONS_STAFF_INVITED",
  "ADMISSIONS_STAFF_ASSIGNED",
  "ADMISSIONS_STAFF_ROLE_CHANGED",
  "ADMISSIONS_STAFF_STATUS_CHANGED",
  "ADMISSIONS_MODULE_ACCESS_GRANTED",
  "ADMISSIONS_MODULE_ACCESS_REVOKED",
  "ADMISSIONS_STAFF_PASSWORD_RESET_SENT",
  "LEAD_PRIMARY_SOURCE_CHANGED",
  "LEAD_CLOSING_SOURCE_SET",
  "LEAD_IMPORT_CONFIRMED",
  "FEE_DISCUSSION_SAVED",
  "COUNSELLOR_DISCUSSION_SAVED",
  "DOCUMENT_UPLOAD_LINK_CREATED",
  "APPLICATION_DOCUMENTS_REQUESTED",
  "APPLICATION_INVITATION_CREATED",
  "MET_ATTEMPT_CREATED",
  "MET_ATTEMPT_CANCELLED",
  "COMMUNICATION_JOB_QUEUED",
  "COMMUNICATION_JOB_RETRIED",
  "COMMUNICATION_DEFAULT_TEMPLATES_INSTALLED",
  "COMMUNICATION_DEFAULT_REMINDER_RULES_INSTALLED",
  "COMMUNICATION_DEFAULT_AUTOMATION_RULES_INSTALLED",
  "STUDENT_HANDOVER_REVIEW_RESOLVED",
] as const;

export const ACADEMICS_AUDIT_ACTIONS = [
  "STUDENT_CREATED",
  "STUDENT_UPDATED",
  "STUDENT_STATUS_CHANGED",
  "FACULTY_CREATED",
  "FACULTY_UPDATED",
  "FACULTY_STATUS_CHANGED",
  "USER_ROLE_ASSIGNED",
  "ENROLMENT_CREATED",
  "ENROLMENT_CLOSED",
  "STUDENT_PROGRESSED",
  "FACULTY_ASSIGNMENT_CREATED",
  "FACULTY_ASSIGNMENT_ENDED",
  "COORDINATOR_SCOPE_ASSIGNED",
  "COORDINATOR_SCOPE_CHANGED",
  "ACADEMICS_STAFF_INVITATION_CREATED",
  "PENDING_IMPORT_MAPPING_APPLIED",
  "STUDENT_INTAKE_ENROLLED",
  "STUDENT_INTAKE_ENROLMENT_FAILED",
  "STUDENT_INTAKE_IDENTITY_CONFLICT",
  "TIMETABLE_CREATED",
  "TIMETABLE_UPDATED",
  "TIMETABLE_ARCHIVED",
  "ATTENDANCE_SESSION_CREATED",
  "ATTENDANCE_SESSION_SUBMITTED",
  "ATTENDANCE_SESSION_CANCELLED",
  "ATTENDANCE_DRAFT_SAVED",
  "ATTENDANCE_MARKED",
  "ATTENDANCE_CORRECTION_REQUESTED",
  "ATTENDANCE_CORRECTION_APPROVED",
  "ATTENDANCE_CORRECTION_REJECTED",
  "ATTENDANCE_CORRECTED",
  "ATTENDANCE_REPORT_EXPORTED",
  "ATTENDANCE_COLLEGE_LEAVE_DECLARED",
  "MASTER_CREATED",
  "MASTER_UPDATED",
  "MASTER_ARCHIVED",
  "MASTER_REACTIVATED",
  "SUBJECT_SYLLABUS_CREATED",
  "SUBJECT_SYLLABUS_UPDATED",
  "CREATE",
  "UPDATE_DRAFT",
  "SCHEDULE",
  "COMPLETE",
  "CANCEL",
  "RESCHEDULE",
] as const;

export const PLACEMENT_AUDIT_ACTIONS = [
  "PLACEMENT_COORDINATOR_ASSIGNED",
  "PLACEMENT_COORDINATOR_REVOKED",
  "PLACEMENT_DRIVE_CREATED",
  "PLACEMENT_DRIVE_UPDATED",
  "PLACEMENT_COMPANY_CREATED",
  "PLACEMENT_COMPANY_UPDATED",
  "PLACEMENT_COMPANY_STATUS_CHANGED",
] as const;

const CAMPUS_SET = new Set<string>(CAMPUS_AUDIT_ACTIONS);
const SYSTEM_SET = new Set<string>(SYSTEM_AUDIT_ACTIONS);
const ADMISSIONS_SET = new Set<string>(ADMISSIONS_AUDIT_ACTIONS);
const ACADEMICS_SET = new Set<string>(ACADEMICS_AUDIT_ACTIONS);
const PLACEMENT_SET = new Set<string>(PLACEMENT_AUDIT_ACTIONS);
const SUPER_ADMIN_SET = new Set<string>(PLATFORM_AUDIT_ACTIONS);

export function isAuditCategory(value: string | null | undefined): value is AuditCategory {
  return Boolean(value && (AUDIT_CATEGORIES as readonly string[]).includes(value));
}

export function actionsForCategory(category: AuditCategory): readonly string[] | null {
  switch (category) {
    case "ALL":
      return null;
    case "SUPER_ADMIN":
      return PLATFORM_AUDIT_ACTIONS;
    case "CAMPUS":
      return CAMPUS_AUDIT_ACTIONS;
    case "SYSTEM":
      return SYSTEM_AUDIT_ACTIONS;
    case "ADMISSIONS":
      return ADMISSIONS_AUDIT_ACTIONS;
    case "ACADEMICS":
      return ACADEMICS_AUDIT_ACTIONS;
    case "PLACEMENT":
      return PLACEMENT_AUDIT_ACTIONS;
    default:
      return null;
  }
}

export function categorizeAuditAction(input: {
  action: string;
  entityType?: string | null;
  metadataModule?: string | null;
}): Exclude<AuditCategory, "ALL"> {
  const moduleCode = input.metadataModule?.toUpperCase() ?? "";
  if (moduleCode === "ADMISSIONS") return "ADMISSIONS";
  if (moduleCode === "ACADEMICS") return "ACADEMICS";
  if (moduleCode === "PLACEMENTS" || moduleCode === "PLACEMENT") return "PLACEMENT";

  if (SUPER_ADMIN_SET.has(input.action)) return "SUPER_ADMIN";
  if (CAMPUS_SET.has(input.action)) return "CAMPUS";
  if (SYSTEM_SET.has(input.action)) return "SYSTEM";
  if (ADMISSIONS_SET.has(input.action)) return "ADMISSIONS";
  if (PLACEMENT_SET.has(input.action)) return "PLACEMENT";
  if (ACADEMICS_SET.has(input.action)) return "ACADEMICS";

  const entity = (input.entityType ?? "").toLowerCase();
  if (entity.includes("admission") || entity.includes("lead") || entity.includes("application")) {
    return "ADMISSIONS";
  }
  if (entity.includes("placement") || entity.includes("drive") || entity.includes("company")) {
    return "PLACEMENT";
  }
  if (
    entity.includes("campus") ||
    entity.includes("user_campus") ||
    entity === "campuses"
  ) {
    return "CAMPUS";
  }
  if (
    entity.includes("student") ||
    entity.includes("faculty") ||
    entity.includes("attendance") ||
    entity.includes("timetable") ||
    entity.includes("enrolment") ||
    entity.includes("assessment")
  ) {
    return "ACADEMICS";
  }
  if (entity.includes("auth") || entity.includes("email") || entity.includes("notification")) {
    return "SYSTEM";
  }

  // Unknown but present — keep visible under Super Admin oversight rather than hiding.
  return "SUPER_ADMIN";
}

export function categoryLabel(category: Exclude<AuditCategory, "ALL"> | string): string {
  if (category in AUDIT_CATEGORY_LABEL) {
    return AUDIT_CATEGORY_LABEL[category as Exclude<AuditCategory, "ALL">];
  }
  return category;
}

const ACTION_LABELS: Record<string, string> = {
  MODULE_ACCESS_GRANTED: "Module access granted",
  MODULE_ACCESS_REVOKED: "Module access revoked",
  MODULE_ADMIN_ASSIGNED: "Module Admin assigned",
  MODULE_ADMIN_REVOKED: "Module Admin revoked",
  USER_STATUS_CHANGED: "User status changed",
  PLATFORM_USER_INVITED: "User invited",
  USER_CAMPUS_ASSIGNED: "Campus access assigned",
  USER_CAMPUS_REASSIGNED: "Campus access reassigned",
  USER_CAMPUS_ACCESS_CLOSED: "Campus access closed",
  CAMPUS_UPDATED: "Campus updated",
  CAMPUS_STATUS_CHANGED: "Campus status changed",
  STUDENT_CAMPUS_TRANSFER_REQUESTED: "Campus transfer requested",
  STUDENT_CAMPUS_TRANSFER_COMPLETED: "Campus transfer completed",
  STUDENT_CAMPUS_TRANSFER_CANCELLED: "Campus transfer cancelled",
  AUTH_LOGIN: "Signed in",
  AUTH_LOGOUT: "Signed out",
  ADMISSIONS_STAFF_INVITED: "Admissions staff invited",
  LEAD_IMPORT_CONFIRMED: "Lead import confirmed",
  STUDENT_HANDOVER_REVIEW_RESOLVED: "Handover review resolved",
  PLACEMENT_DRIVE_CREATED: "Placement drive created",
  PLACEMENT_DRIVE_UPDATED: "Placement drive updated",
  PLACEMENT_COMPANY_CREATED: "Company created",
  PLACEMENT_COMPANY_UPDATED: "Company updated",
  PLACEMENT_COMPANY_STATUS_CHANGED: "Company status changed",
  PLACEMENT_COORDINATOR_ASSIGNED: "Placement coordinator assigned",
  PLACEMENT_COORDINATOR_REVOKED: "Placement coordinator revoked",
  STUDENT_CREATED: "Student created",
  STUDENT_UPDATED: "Student updated",
  STUDENT_STATUS_CHANGED: "Student status changed",
  FACULTY_CREATED: "Faculty created",
  FACULTY_UPDATED: "Faculty updated",
  FACULTY_STATUS_CHANGED: "Faculty status changed",
  TIMETABLE_CREATED: "Timetable created",
  TIMETABLE_UPDATED: "Timetable updated",
  TIMETABLE_ARCHIVED: "Timetable archived",
  ATTENDANCE_MARKED: "Attendance marked",
  ATTENDANCE_SESSION_CREATED: "Attendance session created",
  ATTENDANCE_SESSION_SUBMITTED: "Attendance session submitted",
  ENROLMENT_CREATED: "Enrolment created",
  FACULTY_ASSIGNMENT_CREATED: "Faculty mapped to section",
  FACULTY_ASSIGNMENT_ENDED: "Faculty mapping ended",
};

export function auditActionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  if (!action.trim()) return "Unknown action";
  return action.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

/** Filter dropdown: platform + campus + a few high-traffic module events. */
export const AUDIT_FILTER_ACTION_OPTIONS: readonly string[] = [
  ...PLATFORM_AUDIT_ACTIONS,
  ...CAMPUS_AUDIT_ACTIONS,
  "AUTH_LOGIN",
  "AUTH_LOGOUT",
  "LEAD_IMPORT_CONFIRMED",
  "STUDENT_HANDOVER_REVIEW_RESOLVED",
  "PLACEMENT_DRIVE_CREATED",
  "PLACEMENT_DRIVE_UPDATED",
  "STUDENT_CREATED",
  "FACULTY_ASSIGNMENT_CREATED",
  "ATTENDANCE_MARKED",
  "TIMETABLE_UPDATED",
];
