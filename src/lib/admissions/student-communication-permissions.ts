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
 * Stored capability names. Explicit staff overrides use these keys.
 * Role defaults stay in code so an empty grant table preserves Lead Ops.
 */
export const STUDENT_COMMUNICATION_CAPABILITIES = [
  "view_history",
  "send_individual",
  "use_templates",
  "write_custom",
  "schedule",
  "cancel_scheduled",
  "send_selected_group",
  "run_bulk",
  "manage_templates",
  "manage_grants",
] as const;

export type StudentCommunicationCapability = (typeof STUDENT_COMMUNICATION_CAPABILITIES)[number];

export type StaffCommunicationOverride = {
  capability: StudentCommunicationCapability;
  allowed: boolean;
};

const CAPABILITY_FLAG: Record<
  StudentCommunicationCapability,
  keyof StudentCommunicationCapabilities
> = {
  view_history: "canViewStudentCommunicationHistory",
  send_individual: "canSendStudentRecordEmail",
  use_templates: "canUseApprovedEmailTemplates",
  write_custom: "canWriteCustomEmailContent",
  schedule: "canScheduleStudentRecordEmail",
  cancel_scheduled: "canCancelScheduledStudentEmail",
  send_selected_group: "canSendSelectedStudentGroupEmail",
  run_bulk: "canRunBulkEmailCampaigns",
  manage_templates: "canManageEmailTemplates",
  manage_grants: "canManageCommunicationPermissions",
};

export function isStudentCommunicationCapability(
  value: string,
): value is StudentCommunicationCapability {
  return (STUDENT_COMMUNICATION_CAPABILITIES as readonly string[]).includes(value);
}

/**
 * Role defaults.
 * - Lead Ops: send/schedule/template/history/cancel + template/grant admin.
 *   Custom content, selected groups and bulk stay denied until an explicit override.
 * - Assigned counsellors (non–Lead Ops): individual send, approved templates, history
 *   for records they already own (server enforces assignment). No custom/schedule/bulk/grants
 *   unless an explicit override allows them.
 * - Everyone else stays deny-by-default.
 */
export function roleStudentCommunicationCapabilities(input: {
  canManageLeadOps: boolean;
  isAdmissionsCounsellor?: boolean;
}): StudentCommunicationCapabilities {
  if (input.canManageLeadOps) {
    return {
      canViewStudentCommunicationHistory: true,
      canSendStudentRecordEmail: true,
      canUseApprovedEmailTemplates: true,
      canWriteCustomEmailContent: false,
      canScheduleStudentRecordEmail: true,
      canCancelScheduledStudentEmail: true,
      canSendSelectedStudentGroupEmail: false,
      canRunBulkEmailCampaigns: false,
      canManageEmailTemplates: true,
      canManageCommunicationPermissions: true,
    };
  }
  if (input.isAdmissionsCounsellor) {
    return {
      canViewStudentCommunicationHistory: true,
      canSendStudentRecordEmail: true,
      canUseApprovedEmailTemplates: true,
      canWriteCustomEmailContent: false,
      canScheduleStudentRecordEmail: false,
      canCancelScheduledStudentEmail: false,
      canSendSelectedStudentGroupEmail: false,
      canRunBulkEmailCampaigns: false,
      canManageEmailTemplates: false,
      canManageCommunicationPermissions: false,
    };
  }
  return { ...DENIED_STUDENT_COMMUNICATION_CAPABILITIES };
}

/** Explicit staff rows replace the role default for that capability only. */
export function applyStaffCommunicationOverrides(
  defaults: StudentCommunicationCapabilities,
  overrides: readonly StaffCommunicationOverride[],
): StudentCommunicationCapabilities {
  const next = { ...defaults };
  for (const row of overrides) {
    const flag = CAPABILITY_FLAG[row.capability];
    if (!flag) continue;
    next[flag] = row.allowed === true;
  }
  return next;
}

/**
 * Effective permission. Missing override rows keep the role default.
 * An explicit override wins even when it denies a Lead Ops default.
 */
export function resolveStudentCommunicationCapabilities(input: {
  canManageLeadOps: boolean;
  isAdmissionsCounsellor?: boolean;
  overrides?: readonly StaffCommunicationOverride[];
}): StudentCommunicationCapabilities {
  return applyStaffCommunicationOverrides(
    roleStudentCommunicationCapabilities({
      canManageLeadOps: input.canManageLeadOps,
      isAdmissionsCounsellor: input.isAdmissionsCounsellor,
    }),
    input.overrides ?? [],
  );
}

export function capabilityFlag(
  capability: StudentCommunicationCapability,
): keyof StudentCommunicationCapabilities {
  return CAPABILITY_FLAG[capability];
}

/**
 * Revoking send or template use cancels every pending manual student-record
 * job. Revoking only schedule cancels future-dated jobs and leaves a send-now
 * queue item that is already due.
 */
export function pendingStudentEmailCancelMode(
  before: StudentCommunicationCapabilities,
  after: StudentCommunicationCapabilities,
): "NONE" | "ALL_PENDING" | "FUTURE_ONLY" {
  const couldSend = before.canSendStudentRecordEmail && before.canUseApprovedEmailTemplates;
  const canStillSend = after.canSendStudentRecordEmail && after.canUseApprovedEmailTemplates;
  if (couldSend && !canStillSend) return "ALL_PENDING";
  if (before.canScheduleStudentRecordEmail && !after.canScheduleStudentRecordEmail) {
    return "FUTURE_ONLY";
  }
  return "NONE";
}

export function assertCanManageCommunicationGrants(caps: StudentCommunicationCapabilities) {
  if (!caps.canManageCommunicationPermissions) {
    throw new AppError("FORBIDDEN", "You do not have permission to manage communication grants.");
  }
}

/**
 * Grant edits are server-side. Callers must pass the session user id and the
 * membership institution, never a client-supplied institution or actor.
 * Counsellors cannot edit grants, including their own row.
 * manage_grants cannot be turned on for a role that does not already have it.
 */
export function assertStaffCommunicationGrantChange(input: {
  actorUserId: string;
  targetUserId: string;
  actorCanManageGrants: boolean;
  capability: StudentCommunicationCapability;
  allowed: boolean;
  targetRoleCanManageGrants: boolean;
}) {
  if (!input.actorCanManageGrants) {
    throw new AppError("FORBIDDEN", "You do not have permission to manage communication grants.");
  }
  if (!input.actorUserId || input.actorUserId === input.targetUserId) {
    throw new AppError("FORBIDDEN", "You cannot change your own communication permissions.");
  }
  if (input.capability === "manage_grants" && input.allowed && !input.targetRoleCanManageGrants) {
    throw new AppError(
      "FORBIDDEN",
      "Grant management cannot be given to a role that does not already administer Admissions.",
    );
  }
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

export function assertCanRunBulkEmailCampaigns(caps: StudentCommunicationCapabilities) {
  if (!caps.canRunBulkEmailCampaigns) {
    throw new AppError("FORBIDDEN", "Bulk email campaigns are not enabled for your role.");
  }
}

export type OfficialStudentEmailTemplateScope =
  | "MET"
  | "INTERVIEW"
  | "OFFER"
  | "ADMISSION"
  | "FINANCIAL";

/** Official MET, interview, offer, admission and fee templates need a separate scope. */
export function officialStudentEmailTemplateScope(
  code: string | null | undefined,
): OfficialStudentEmailTemplateScope | null {
  if (!code) return null;
  const value = code.trim().toUpperCase();
  if (!value) return null;
  if (value.startsWith("MET_") || value === "MET") return "MET";
  if (value.startsWith("INTERVIEW_")) return "INTERVIEW";
  if (value.startsWith("FEE_") || value.includes("FINANCIAL")) return "FINANCIAL";
  if (
    value.startsWith("OFFER_") ||
    value === "OFFER_ISSUED" ||
    value === "OFFER_EXPIRY_REMINDER"
  ) {
    return "OFFER";
  }
  if (
    value.startsWith("ADMISSION_") ||
    value === "ADMISSION_CONFIRMATION_PENDING" ||
    value === "ADMISSION_CONFIRMED" ||
    value === "STUDENT_ONBOARDING"
  ) {
    return "ADMISSION";
  }
  return null;
}

/**
 * General templates are allowed on every stage. Official templates are
 * allowed only on the matching stage. Fee templates are not sent from the
 * individual composer.
 */
export function officialTemplateMatchesStage(
  stage: string | null | undefined,
  code: string | null | undefined,
) {
  const scope = officialStudentEmailTemplateScope(code);
  if (!scope || scope === "FINANCIAL") return scope === null;
  return (stage ?? "").trim().toUpperCase() === scope;
}

export function isRestrictedStudentEmailTemplateCode(code: string | null | undefined): boolean {
  if (!code) return false;
  if ((RESTRICTED_STUDENT_EMAIL_TEMPLATE_CODES as readonly string[]).includes(code)) return true;
  return officialStudentEmailTemplateScope(code) !== null;
}

export function actorCanUseOfficialTemplate(
  scope: OfficialStudentEmailTemplateScope,
  actor: {
    canManageLeadOps: boolean;
    canManageApplications: boolean;
    canManageInterviews: boolean;
    canManageOffers: boolean;
    canManageConfirmations: boolean;
  },
) {
  if (actor.canManageLeadOps) return true;
  if (scope === "MET") return actor.canManageApplications;
  if (scope === "INTERVIEW") return actor.canManageInterviews;
  if (scope === "OFFER") return actor.canManageOffers;
  if (scope === "ADMISSION") return actor.canManageConfirmations;
  return false;
}

export const STAFF_COMMUNICATION_CAPABILITY_LABELS: Record<StudentCommunicationCapability, string> = {
  view_history: "View history",
  send_individual: "Send individual email",
  use_templates: "Use approved templates",
  write_custom: "Write custom content",
  schedule: "Schedule for later",
  cancel_scheduled: "Cancel scheduled email",
  send_selected_group: "Email a selected group",
  run_bulk: "Run bulk campaigns",
  manage_templates: "Manage templates",
  manage_grants: "Manage grants",
};
