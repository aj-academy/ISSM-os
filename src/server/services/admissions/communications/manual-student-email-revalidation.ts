import "server-only";

import { canManageAdmissionsLeadOps } from "@/lib/admissions/access";
import { isValidCommunicationEmail } from "@/lib/admissions/communications/policy";
import {
  evaluateManualStudentRecordDispatch,
  studentRecordStageStillRelevant,
  type ManualDispatchDecision,
} from "@/lib/admissions/manual-student-email-revalidation";
import {
  resolveStudentCommunicationCapabilities,
  type StaffCommunicationOverride,
} from "@/lib/admissions/student-communication-permissions";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { loadStaffCommunicationOverrides } from "@/server/services/admissions/communications/staff-communication-overrides";
import type { AdmissionCommunicationJobClaimed } from "@/server/services/admissions/communications/jobs";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/**
 * Re-check a claimed manual student-record email before provider handoff.
 * Facts come from the database. Job payload institution and actor ids are the
 * trusted columns written by the server, not a client recipient.
 * If the sender, assignment, stage or recipient cannot be confirmed, do not send.
 */
export async function revalidateClaimedManualStudentEmail(
  service: ServiceClient,
  job: AdmissionCommunicationJobClaimed,
  nowMs = Date.now(),
): Promise<ManualDispatchDecision> {
  const base = {
    status: job.status,
    scheduledForIso: job.scheduled_for,
    createdAtIso: job.created_at,
    nowMs,
    createdByUserId: job.created_by_user_id ?? null,
    canSend: false,
    canUseTemplates: false,
    canSchedule: false,
    assignmentOk: false,
    stageOk: false,
    recipientOk: false,
    duplicate: Boolean(job.provider_message_id),
  };

  if (!job.created_by_user_id) {
    return evaluateManualStudentRecordDispatch(base);
  }

  try {
    const actor = await loadActorCommunication(service, job.institution_id, job.created_by_user_id);
    const record = await loadRecordFacts(service, job);
    const recipientOk = isValidCommunicationEmail(record.email ?? "");
    const stage = studentRecordStageStillRelevant({
      stage: job.manual_stage,
      leadStatus: record.leadStatus,
      applicationStatus: record.applicationStatus,
    });
    return evaluateManualStudentRecordDispatch({
      ...base,
      canSend: actor.caps.canSendStudentRecordEmail,
      canUseTemplates: actor.caps.canUseApprovedEmailTemplates,
      canSchedule: actor.caps.canScheduleStudentRecordEmail,
      assignmentOk: record.assignmentOk && record.campusOk,
      stageOk: stage.ok,
      recipientOk,
      duplicate: Boolean(job.provider_message_id),
    });
  } catch (error) {
    logger.error("manual student email revalidation failed closed", {
      code: error instanceof Error ? error.name : "UNKNOWN",
    });
    return evaluateManualStudentRecordDispatch(base);
  }
}

async function loadActorCommunication(
  service: ServiceClient,
  institutionId: string,
  userId: string,
) {
  const [{ data: roleRows }, { data: moduleRows }, { data: membership }, overrides] =
    await Promise.all([
      service.from("user_roles").select("status, roles!inner(code)").eq("user_id", userId),
      service
        .from("user_module_roles")
        .select("status, modules!inner(code, status), roles!inner(code)")
        .eq("user_id", userId),
      service
        .from("admissions_staff_memberships")
        .select("role_code, status, institution_id")
        .eq("user_id", userId)
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .maybeSingle(),
      loadStaffCommunicationOverrides(institutionId, userId),
    ]);

  const roles = extractRoles(roleRows);
  const moduleRoles = extractModuleRoles(moduleRows);
  const hasAdmissions =
    roles.includes("GLOBAL_SUPER_ADMIN") ||
    roles.includes("SUPER_ADMIN") ||
    moduleRoles.some((row) => row.module === "ADMISSIONS") ||
    Boolean(membership);
  const staffRole = membership?.role_code ? String(membership.role_code) : null;
  const canManageLeadOps = canManageAdmissionsLeadOps(
    roles,
    hasAdmissions,
    moduleRoles,
    staffRole,
  );
  const userActive = await userIsActive(service, userId, institutionId);
  const caps = userActive
    ? resolveStudentCommunicationCapabilities({
        canManageLeadOps,
        overrides: overrides as StaffCommunicationOverride[],
      })
    : resolveStudentCommunicationCapabilities({ canManageLeadOps: false });
  const campusIds = await activeCampusIds(service, institutionId, userId);
  return { caps, canManageLeadOps, campusIds };
}

async function loadRecordFacts(service: ServiceClient, job: AdmissionCommunicationJobClaimed) {
  let leadStatus: string | null = null;
  let assignedTo: string | null = null;
  let applicationStatus: string | null = null;
  let applicationCampus: string | null = null;
  let email: string | null = null;
  let assignmentOk = false;

  if (job.lead_id) {
    const { data: lead } = await service
      .from("admission_leads")
      .select("id, status, assigned_to_user_id, email, deleted_at, institution_id")
      .eq("id", job.lead_id)
      .eq("institution_id", job.institution_id)
      .maybeSingle();
    if (!lead || lead.deleted_at) {
      return {
        leadStatus,
        applicationStatus,
        email: null,
        assignmentOk: false,
        campusOk: false,
      };
    }
    leadStatus = String(lead.status ?? "");
    assignedTo = (lead.assigned_to_user_id as string | null) ?? null;
    email = (lead.email as string | null) ?? null;
  }

  if (job.application_id) {
    const { data: application } = await service
      .from("admission_applications")
      .select("id, status, campus_id, applicant_id, institution_id")
      .eq("id", job.application_id)
      .eq("institution_id", job.institution_id)
      .maybeSingle();
    if (!application) {
      return {
        leadStatus,
        applicationStatus,
        email: null,
        assignmentOk: false,
        campusOk: false,
      };
    }
    applicationStatus = String(application.status ?? "");
    applicationCampus = (application.campus_id as string | null) ?? null;
    if (application.applicant_id) {
      const { data: applicant } = await service
        .from("admission_applicants")
        .select("email")
        .eq("id", application.applicant_id)
        .eq("institution_id", job.institution_id)
        .maybeSingle();
      if (applicant?.email) email = String(applicant.email);
    }
    if (!job.lead_id) {
      const { data: linked } = await service
        .from("admission_leads")
        .select("assigned_to_user_id, status, deleted_at")
        .eq("institution_id", job.institution_id)
        .eq("converted_application_id", job.application_id)
        .is("deleted_at", null)
        .maybeSingle();
      if (linked) {
        assignedTo = (linked.assigned_to_user_id as string | null) ?? null;
        leadStatus = leadStatus ?? String(linked.status ?? "");
      }
    }
  }

  const actor = await loadActorCommunication(service, job.institution_id, job.created_by_user_id!);
  if (actor.canManageLeadOps) {
    assignmentOk = true;
  } else {
    assignmentOk = Boolean(assignedTo && assignedTo === job.created_by_user_id);
  }

  let campusOk = false;
  if (job.application_id) {
    if (!applicationCampus) campusOk = false;
    else if (actor.campusIds.length === 1) campusOk = actor.campusIds[0] === applicationCampus;
    else if (actor.campusIds.length === 0 && actor.canManageLeadOps) campusOk = true;
    else campusOk = false;
  } else if (!actor.canManageLeadOps) {
    campusOk = actor.campusIds.length === 1;
  } else {
    campusOk = true;
  }

  return { leadStatus, applicationStatus, email, assignmentOk, campusOk };
}

async function userIsActive(service: ServiceClient, userId: string, institutionId: string) {
  const { data } = await service
    .from("users")
    .select("id, status, institution_id")
    .eq("id", userId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  return Boolean(data && data.status === "ACTIVE");
}

async function activeCampusIds(service: ServiceClient, institutionId: string, userId: string) {
  const { data } = await service
    .from("user_campus_access")
    .select("campus_id")
    .eq("institution_id", institutionId)
    .eq("user_id", userId)
    .eq("status", "ACTIVE");
  return (data ?? []).map((row) => String(row.campus_id)).filter(Boolean);
}

function extractRoles(rows: unknown): RoleCode[] {
  if (!Array.isArray(rows)) return [];
  const codes: RoleCode[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as { status?: string; roles?: { code?: string } | { code?: string }[] };
    if (record.status && record.status !== "ACTIVE") continue;
    const role = Array.isArray(record.roles) ? record.roles[0] : record.roles;
    if (role?.code) codes.push(role.code as RoleCode);
  }
  return codes;
}

function extractModuleRoles(rows: unknown): ModuleRoleAssignment[] {
  if (!Array.isArray(rows)) return [];
  const assignments: ModuleRoleAssignment[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as {
      status?: string;
      modules?: { code?: string; status?: string } | { code?: string; status?: string }[];
      roles?: { code?: string } | { code?: string }[];
    };
    if (record.status && record.status !== "ACTIVE") continue;
    const moduleRow = Array.isArray(record.modules) ? record.modules[0] : record.modules;
    const role = Array.isArray(record.roles) ? record.roles[0] : record.roles;
    if (!moduleRow?.code || moduleRow.status === "INACTIVE" || !role?.code) continue;
    assignments.push({ module: moduleRow.code, role: role.code });
  }
  return assignments;
}
