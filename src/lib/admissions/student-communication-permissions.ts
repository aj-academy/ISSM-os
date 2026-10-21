/**
 * Student-record communication hub permissions (Wave 1).
 *
 * Deny-by-default for new privileged capabilities. Role-derived grants only —
 * per-staff overrides require a future migration + Admin UI (Wave 3).
 * Backend must enforce these flags; hiding UI controls is insufficient.
 */
import { AppError } from "@/lib/errors/app-error";

/** Capability flags for individual student-record email (not bulk campaigns). */
export type StudentCommunicationCapabilities = {
  canViewStudentCommunicationHistory: boolean;
  canSendStudentRecordEmail: boolean;
  canUseApprovedEmailTemplates: boolean;
  canWriteCustomEmailContent: boolean;
  canScheduleStudentRecordEmail: boolean;
  canCancelScheduledStudentEmail: boolean;
  canSendSelectedStudentGroupEmail: boolean;
  canRunBulkEmailCampaigns: boolean;
  canManageEmailTemplates: boolean;
  canManageCommunicationPermissions: boolean;
};

export const DENIED_STUDENT_COMMUNICATION_CAPABILITIES: StudentCommunicationCapabilities = {
  canViewStudentCommunicationHistory: false,
  canSendStudentRecordEmail: false,
  canUseApprovedEmailTemplates: false,
  canWriteCustomEmailContent: false,
  canScheduleStudentRecordEmail: false,
  canCancelScheduledStudentEmail: false,
  canSendSelectedStudentGroupEmail: false,
  canRunBulkEmailCampaigns: false,
  canManageEmailTemplates: false,
  canManageCommunicationPermissions: false,
};

/**
 * Wave 1 role defaults: Lead Ops (Admin/Manager/GSA path) may send/schedule with
 * approved templates and view history. Counsellors remain denied until Wave 3
 * grants are securely stored and enforced.
 */
export function resolveStudentCommunicationCapabilities(input: {
  canManageLeadOps: boolean;
}): StudentCommunicationCapabilities {
  if (!input.canManageLeadOps) {
    return { ...DENIED_STUDENT_COMMUNICATION_CAPABILITIES };
  }
  return {
    canViewStudentCommunicationHistory: true,
    canSendStudentRecordEmail: true,
    canUseApprovedEmailTemplates: true,
    // Custom free-text subject/body stays deny-by-default until Wave 3 grants.
    canWriteCustomEmailContent: false,
    canScheduleStudentRecordEmail: true,
    canCancelScheduledStudentEmail: true,
    canSendSelectedStudentGroupEmail: false,
    canRunBulkEmailCampaigns: false,
    canManageEmailTemplates: true,
    canManageCommunicationPermissions: true,
  };
}

/** Official offer / admission templates — not for casual counsellor follow-ups. */
export const RESTRICTED_STUDENT_EMAIL_TEMPLATE_CODES = [
  "OFFER_ISSUED",
  "OFFER_EXPIRY_REMINDER",
  "ADMISSION_CONFIRMATION_PENDING",
  "ADMISSION_CONFIRMED",
  "STUDENT_ONBOARDING",
] as const;

export type RestrictedStudentEmailTemplateCode =
  (typeof RESTRICTED_STUDENT_EMAIL_TEMPLATE_CODES)[number];

export function isRestrictedStudentEmailTemplateCode(code: string | null | undefined): boolean {
  if (!code) return false;
  return (RESTRICTED_STUDENT_EMAIL_TEMPLATE_CODES as readonly string[]).includes(code);
}

export function assertCanSendStudentRecordEmail(caps: StudentCommunicationCapabilities) {
  if (!caps.canSendStudentRecordEmail || !caps.canUseApprovedEmailTemplates) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to send individual student emails from Admissions records.",
    );
  }
}

export function assertCanScheduleStudentRecordEmail(caps: StudentCommunicationCapabilities) {
  if (!caps.canScheduleStudentRecordEmail) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to schedule individual student emails.",
    );
  }
}

export function assertCanCancelScheduledStudentEmail(caps: StudentCommunicationCapabilities) {
  if (!caps.canCancelScheduledStudentEmail) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to cancel scheduled student emails.",
    );
  }
}

export function assertCanWriteCustomEmailContent(caps: StudentCommunicationCapabilities) {
  if (!caps.canWriteCustomEmailContent) {
    throw new AppError(
      "FORBIDDEN",
      "Custom email subject and message require an explicit communication grant.",
    );
  }
}

export function assertCanSendSelectedStudentGroup(caps: StudentCommunicationCapabilities) {
  if (!caps.canSendSelectedStudentGroupEmail) {
    throw new AppError(
      "FORBIDDEN",
      "Selected-group email is not enabled for your role.",
    );
  }
}
