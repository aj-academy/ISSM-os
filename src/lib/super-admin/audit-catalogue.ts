/**
 * Management-facing audit categories and known event catalogues.
 * Derived from actual writers (writeAuditLog + SQL RPCs), not invented fields.
 */

import { PLATFORM_AUDIT_ACTIONS } from "@/lib/super-admin/kpi-definitions";
import { ACADEMIC_ASSESSMENT_AUDIT_ACTIONS } from "@/types/academic-assessments";
import { ACADEMIC_MARKS_AUDIT_ACTIONS } from "@/types/academic-marks";
import {
  PLACEMENT_COMPANY_AUDIT_ACTIONS,
  PLACEMENT_DRIVE_AUDIT_ACTIONS,
  PLACEMENT_FINAL_SELECTION_AUDIT_ACTIONS,
  PLACEMENT_JOINING_AUDIT_ACTIONS,
  PLACEMENT_OFFER_AUDIT_ACTIONS,
  PLACEMENT_REGISTRATION_AUDIT_ACTIONS,
  PLACEMENT_SELECTION_AUDIT_ACTIONS,
} from "@/types/placement";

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
  "STUDENT_CAMPUS_TRANSFER_STARTED",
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
  "LEAD_CREATED",
  "LEAD_UPDATED",
  "LEAD_STATUS_CHANGED",
  "LEAD_DELETED",
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "LEAD_BULK_ASSIGNED",
  "LEAD_CONVERTED",
  "LEAD_PRIMARY_SOURCE_CHANGED",
  "LEAD_CLOSING_SOURCE_SET",
  "LEAD_IMPORT_PREVIEWED",
  "LEAD_IMPORT_CONFIRMED",
  "LEAD_IMPORT_OPTIONALS_DISCARDED",
  "LEAD_DUPLICATE_RESOLVED",
  "LEAD_ASSIGNMENT_SETTINGS_UPDATED",
  "LEAD_ASSIGNMENT_RULE_SAVED",
  "LEAD_ASSIGNMENT_RULE_STATUS_CHANGED",
  "APPLICATION_CREATED",
  "APPLICATION_UPDATED",
  "APPLICATION_SUBMITTED",
  "APPLICATION_CANCELLED",
  "APPLICATION_DOCUMENTS_REQUESTED",
  "APPLICATION_INVITATION_CREATED",
  "ADMISSION_CONFIRMED",
  "ADMISSION_CONFIRMATION_CANCELLED",
  "FEE_DISCUSSION_SAVED",
  "COUNSELLOR_DISCUSSION_SAVED",
  "DOCUMENT_UPLOAD_LINK_CREATED",
  "MET_ATTEMPT_CREATED",
  "MET_ATTEMPT_CANCELLED",
  "MET_ATTEMPT_LINK_ISSUED",
  "COMMUNICATION_JOB_QUEUED",
  "COMMUNICATION_JOB_RETRIED",
  "COMMUNICATION_DEFAULT_TEMPLATES_INSTALLED",
  "COMMUNICATION_DEFAULT_REMINDER_RULES_INSTALLED",
  "COMMUNICATION_DEFAULT_AUTOMATION_RULES_INSTALLED",
  "WHATSAPP_CONSENT_GRANTED",
  "WHATSAPP_CONSENT_UPDATED",
  "WHATSAPP_OPT_OUT_RECORDED",
  "WHATSAPP_PENDING_JOBS_CANCELLED",
  "STUDENT_HANDOVER_REVIEW_RESOLVED",
] as const;

export const ACADEMICS_AUDIT_ACTIONS = [
  "STUDENT_CREATED",
  "STUDENT_CREATION_FAILED",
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
  "ACADEMICS_STAFF_INVITATION_RESENT",
  "PENDING_IMPORT_MAPPING_APPLIED",
  "STUDENT_INTAKE_ENROLLED",
  "STUDENT_INTAKE_ENROLMENT_FAILED",
  "STUDENT_INTAKE_IDENTITY_CONFLICT",
  "TIMETABLE_CREATED",
  "TIMETABLE_UPDATED",
  "TIMETABLE_PUBLISHED",
  "TIMETABLE_ARCHIVED",
  "TIMETABLE_CANCELLED",
  "TIMETABLE_RESCHEDULED",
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
  "MASTER_DELETED",
  "MASTER_RESTORED",
  "SUBJECT_SYLLABUS_CREATED",
  "SUBJECT_SYLLABUS_UPDATED",
  "STUDENT_HOUSE_ASSIGNED",
  "STUDENT_HOUSE_CLOSED",
  "ACADEMIC_HOUSE_CREATED",
  "ACADEMIC_HOUSE_UPDATED",
  "ACADEMIC_HOUSE_MENTOR_ASSIGNED",
  "ACADEMIC_HOUSE_MENTOR_CLOSED",
  ...ACADEMIC_ASSESSMENT_AUDIT_ACTIONS,
  ...ACADEMIC_MARKS_AUDIT_ACTIONS,
] as const;

export const PLACEMENT_AUDIT_ACTIONS = [
  "PLACEMENT_COORDINATOR_ASSIGNED",
  "PLACEMENT_COORDINATOR_REVOKED",
  ...PLACEMENT_COMPANY_AUDIT_ACTIONS,
  ...PLACEMENT_DRIVE_AUDIT_ACTIONS,
  ...PLACEMENT_REGISTRATION_AUDIT_ACTIONS,
  ...PLACEMENT_OFFER_AUDIT_ACTIONS,
  ...PLACEMENT_SELECTION_AUDIT_ACTIONS,
  ...PLACEMENT_FINAL_SELECTION_AUDIT_ACTIONS,
  ...PLACEMENT_JOINING_AUDIT_ACTIONS,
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

  const action = input.action;
  if (
    action.startsWith("LEAD_") ||
    action.startsWith("APPLICATION_") ||
    action.startsWith("ADMISSION_") ||
    action.startsWith("MET_") ||
    action.startsWith("COMMUNICATION_") ||
    action.startsWith("ADMISSIONS_")
  ) {
    return "ADMISSIONS";
  }
  if (
    action.startsWith("ASSESSMENT_") ||
    action.startsWith("MARKS_") ||
    action.startsWith("TIMETABLE_") ||
    action.startsWith("ATTENDANCE_") ||
    action.startsWith("ENROLMENT_") ||
    action.startsWith("STUDENT_HOUSE_") ||
    action.startsWith("ACADEMIC_HOUSE_") ||
    action.startsWith("STUDENT_INTAKE_") ||
    action.startsWith("FACULTY_") ||
    action.startsWith("MASTER_")
  ) {
    return "ACADEMICS";
  }
  if (action.startsWith("PLACEMENT_")) return "PLACEMENT";
  if (action.startsWith("USER_CAMPUS_") || action.startsWith("CAMPUS_") || action.startsWith("STUDENT_CAMPUS_")) {
    return "CAMPUS";
  }

  const entity = (input.entityType ?? "").toLowerCase();
  if (entity.includes("admission") || entity.includes("lead") || entity.includes("application")) {
    return "ADMISSIONS";
  }
  if (entity.includes("placement") || entity.includes("drive") || entity.includes("company")) {
    return "PLACEMENT";
  }
  if (entity.includes("campus") || entity.includes("user_campus") || entity === "campuses") {
    return "CAMPUS";
  }
  if (
    entity.includes("student") ||
    entity.includes("faculty") ||
    entity.includes("attendance") ||
    entity.includes("timetable") ||
    entity.includes("enrolment") ||
    entity.includes("assessment") ||
    entity.includes("marks") ||
    entity.includes("house")
  ) {
    return "ACADEMICS";
  }
  if (entity.includes("auth") || entity.includes("email") || entity.includes("notification")) {
    return "SYSTEM";
  }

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
  STUDENT_CAMPUS_TRANSFER_STARTED: "Campus transfer started",
  STUDENT_CAMPUS_TRANSFER_COMPLETED: "Campus transfer completed",
  STUDENT_CAMPUS_TRANSFER_CANCELLED: "Campus transfer cancelled",
  AUTH_LOGIN: "Signed in",
  AUTH_LOGOUT: "Signed out",
  ACADEMICS_STAFF_INVITATION_CREATED: "Academics staff invited",
  ACADEMICS_STAFF_INVITATION_RESENT: "Academics staff invitation resent",
  ADMISSIONS_STAFF_INVITED: "Admissions staff invited",
  LEAD_CREATED: "Lead created",
  LEAD_UPDATED: "Lead updated",
  LEAD_STATUS_CHANGED: "Lead status changed",
  LEAD_ASSIGNED: "Lead assigned",
  LEAD_REASSIGNED: "Lead reassigned",
  LEAD_BULK_ASSIGNED: "Leads bulk assigned",
  LEAD_CONVERTED: "Lead converted",
  LEAD_DUPLICATE_RESOLVED: "Duplicate lead resolved",
  LEAD_IMPORT_CONFIRMED: "Lead import confirmed",
  APPLICATION_CREATED: "Application created",
  APPLICATION_UPDATED: "Application updated",
  APPLICATION_SUBMITTED: "Application submitted",
  APPLICATION_CANCELLED: "Application cancelled",
  ADMISSION_CONFIRMED: "Admission confirmed",
  ADMISSION_CONFIRMATION_CANCELLED: "Admission confirmation cancelled",
  STUDENT_HANDOVER_REVIEW_RESOLVED: "Handover review resolved",
  WHATSAPP_CONSENT_GRANTED: "WhatsApp consent granted",
  WHATSAPP_CONSENT_UPDATED: "WhatsApp consent updated",
  WHATSAPP_OPT_OUT_RECORDED: "WhatsApp opt-out recorded",
  WHATSAPP_PENDING_JOBS_CANCELLED: "WhatsApp pending jobs cancelled",
  STUDENT_INTAKE_ENROLLED: "Student intake enrolled",
  MASTER_DELETED: "Academic setup deleted",
  MASTER_RESTORED: "Academic setup restored",
  ASSESSMENT_CREATE: "Assessment created",
  ASSESSMENT_UPDATE: "Assessment updated",
  ASSESSMENT_SCHEDULE: "Assessment scheduled",
  ASSESSMENT_RESCHEDULE: "Assessment rescheduled",
  ASSESSMENT_COMPLETE: "Assessment completed",
  ASSESSMENT_CANCEL: "Assessment cancelled",
  MARKS_DRAFT_SAVE: "Marks draft saved",
  MARKS_SUBMIT: "Marks submitted",
  MARKS_LOCK: "Marks locked",
  MARKS_PUBLISH: "Marks published",
  MARKS_CORRECTION_REQUEST: "Marks correction requested",
  MARKS_CORRECTION_APPROVE: "Marks correction approved",
  MARKS_CORRECTION_REJECT: "Marks correction rejected",
  STUDENT_HOUSE_ASSIGNED: "House assigned",
  STUDENT_HOUSE_CLOSED: "House assignment closed",
  TIMETABLE_CREATED: "Timetable created",
  TIMETABLE_UPDATED: "Timetable updated",
  TIMETABLE_PUBLISHED: "Timetable published",
  TIMETABLE_ARCHIVED: "Timetable archived",
  TIMETABLE_CANCELLED: "Timetable entry cancelled",
  TIMETABLE_RESCHEDULED: "Timetable entry rescheduled",
  ENROLMENT_CREATED: "Enrolment created",
  FACULTY_ASSIGNMENT_CREATED: "Faculty mapped to section",
  FACULTY_ASSIGNMENT_ENDED: "Faculty mapping ended",
  ATTENDANCE_MARKED: "Attendance marked",
  ATTENDANCE_SESSION_CREATED: "Attendance session created",
  ATTENDANCE_SESSION_SUBMITTED: "Attendance session submitted",
  PLACEMENT_DRIVE_REGISTERED: "Candidate registered for drive",
  PLACEMENT_DRIVE_NOT_INTERESTED: "Candidate marked not interested",
  PLACEMENT_COMPANY_FORM_OPENED: "Company application form opened",
  PLACEMENT_OFFER_CREATED: "Offer created",
  PLACEMENT_OFFER_DRAFT_UPDATED: "Offer draft updated",
  PLACEMENT_OFFER_PUBLISHED: "Offer published",
  PLACEMENT_OFFER_ACCEPTED: "Offer accepted",
  PLACEMENT_OFFER_DECLINED: "Offer declined",
  PLACEMENT_OFFER_WITHDRAWN: "Offer withdrawn",
  PLACEMENT_DRIVE_CREATED: "Placement drive created",
  PLACEMENT_DRIVE_UPDATED: "Placement drive updated",
  PLACEMENT_COMPANY_CREATED: "Company created",
  PLACEMENT_COMPANY_UPDATED: "Company updated",
  PLACEMENT_COMPANY_STATUS_CHANGED: "Company status changed",
  PLACEMENT_COORDINATOR_ASSIGNED: "Placement coordinator assigned",
  PLACEMENT_COORDINATOR_REVOKED: "Placement coordinator revoked",
};

export function auditActionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  if (!action.trim()) return "Unknown action";
  return action.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

/** Filter dropdown: platform + campus + high-traffic module events. */
export const AUDIT_FILTER_ACTION_OPTIONS: readonly string[] = [
  ...PLATFORM_AUDIT_ACTIONS,
  ...CAMPUS_AUDIT_ACTIONS,
  "AUTH_LOGIN",
  "AUTH_LOGOUT",
  "LEAD_CREATED",
  "LEAD_UPDATED",
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "LEAD_CONVERTED",
  "LEAD_DUPLICATE_RESOLVED",
  "LEAD_IMPORT_CONFIRMED",
  "APPLICATION_CREATED",
  "APPLICATION_SUBMITTED",
  "APPLICATION_CANCELLED",
  "ADMISSION_CONFIRMED",
  "ADMISSION_CONFIRMATION_CANCELLED",
  "STUDENT_HANDOVER_REVIEW_RESOLVED",
  "STUDENT_INTAKE_ENROLLED",
  "ASSESSMENT_CREATE",
  "ASSESSMENT_SCHEDULE",
  "MARKS_SUBMIT",
  "MARKS_PUBLISH",
  "STUDENT_HOUSE_ASSIGNED",
  "TIMETABLE_UPDATED",
  "ENROLMENT_CREATED",
  "PLACEMENT_DRIVE_REGISTERED",
  "PLACEMENT_COMPANY_FORM_OPENED",
  "PLACEMENT_OFFER_CREATED",
  "PLACEMENT_OFFER_PUBLISHED",
  "PLACEMENT_OFFER_ACCEPTED",
  "PLACEMENT_DRIVE_CREATED",
];
