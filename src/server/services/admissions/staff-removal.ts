import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionsStaffActiveWorkSchema,
  admissionsStaffRemoveSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsSuperAdmin } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  assertAssigneeEligible,
} from "@/server/services/admissions/lead-assignment";
import { listEligibleAssignees } from "@/server/services/admissions/lead-assignment-core";
import {
  ACTIVE_WORKLOAD_STATUSES,
  ADMISSION_CRM_TASK_OPEN_STATUSES,
  ADMISSIONS_STAFF_REMOVAL_REASON,
  admissionsStaffActiveWorkTotal,
  type AdmissionLeadEligibleCounsellor,
  type AdmissionsStaffActiveWorkCounts,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export function mapAdmissionsMembershipLifecycleError(
  error: { message?: string; code?: string } | null,
): never {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_SELF_REMOVE") || message.includes("ADMISSIONS_SELF_STATUS")) {
    throw new AppError("FORBIDDEN", "You cannot change or remove your own Admissions membership.");
  }
  if (message.includes("ADMISSIONS_LAST_ADMIN")) {
    throw new AppError(
      "CONFLICT",
      "Assign another Admissions administrator before removing this user.",
    );
  }
  if (message.includes("STAFF_HAS_ACTIVE_WORK")) {
    throw new AppError(
      "CONFLICT",
      "Unable to remove this staff member because they still own active Admissions work.",
    );
  }
  if (message.includes("ADMISSIONS_FORBIDDEN") || message.includes("ADMISSIONS_INSTITUTION")) {
    throw new AppError("FORBIDDEN", "You cannot manage Admissions access for another institution.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "The selected membership was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  logger.error("Admissions membership lifecycle failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

async function loadMembershipOrThrow(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  membershipId: string,
) {
  const { data, error } = await supabase
    .from("admissions_staff_memberships")
    .select("id, institution_id, user_id, role_code, status")
    .eq("id", membershipId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "The selected membership was not found.");
  return data as {
    id: string;
    institution_id: string;
    user_id: string;
    role_code: string;
    status: string;
  };
}

async function countExact(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  build: () => PromiseLike<{ count: number | null; error: { code?: string } | null }>,
): Promise<number> {
  const { count, error } = await build();
  if (error) {
    logger.error("Admissions staff active-work count failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return count ?? 0;
}

/**
 * Authoritative active ownership used before membership removal.
 * Follow-ups inherit lead ownership; panel rows are cleared inside the remove RPC.
 */
export async function getAdmissionsStaffActiveWork(
  input: unknown,
  requestedInstitutionId?: string,
): Promise<AdmissionsStaffActiveWorkCounts> {
  requireConfigured();
  const ctx = await requireAdmissionsSuperAdmin();
  const institutionId = resolveInstitutionId(
    ctx.session.user.institution_id,
    requestedInstitutionId,
  );
  const parsed = admissionsStaffActiveWorkSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const supabase = await createAuthenticatedServerClient();
  const membership = await loadMembershipOrThrow(supabase, institutionId, parsed.data.id);
  const userId = membership.user_id;

  const [assignedLeads, openFollowUps, openTasks, activePanelAssignments] = await Promise.all([
    countExact(supabase, () =>
      supabase
        .from("admission_leads")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("assigned_to_user_id", userId)
        .is("deleted_at", null)
        .in("status", ACTIVE_WORKLOAD_STATUSES),
    ),
    countExact(supabase, () =>
      supabase
        .from("admission_lead_followups")
        .select("id, admission_leads!inner(assigned_to_user_id, deleted_at, institution_id)", {
          count: "exact",
          head: true,
        })
        .eq("status", "OPEN")
        .eq("admission_leads.assigned_to_user_id", userId)
        .eq("admission_leads.institution_id", institutionId)
        .is("admission_leads.deleted_at", null),
    ),
    countExact(supabase, () =>
      supabase
        .from("admission_crm_tasks")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("assigned_to_user_id", userId)
        .in("status", ADMISSION_CRM_TASK_OPEN_STATUSES),
    ),
    countExact(supabase, () =>
      supabase
        .from("admission_interview_panel_assignments")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("user_id", userId)
        .eq("status", "ACTIVE"),
    ),
  ]);

  return {
    assignedLeads,
    openFollowUps,
    openTasks,
    applications: 0,
    counsellingSessions: 0,
    feeDiscussions: 0,
    activePanelAssignments,
  };
}

/** Ownership that must be reassigned before membership can be removed. Panel rows are RPC-cleared. */
function blockingWorkTotal(counts: AdmissionsStaffActiveWorkCounts): number {
  return counts.assignedLeads + counts.openFollowUps + counts.openTasks;
}

async function reassignOwnedLeads(params: {
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
  institutionId: string;
  fromUserId: string;
  toUserId: string;
  actorUserId: string;
  actorRole: RoleCode;
}): Promise<number> {
  const { data: leads, error } = await params.supabase
    .from("admission_leads")
    .select("id, assigned_to_user_id, status")
    .eq("institution_id", params.institutionId)
    .eq("assigned_to_user_id", params.fromUserId)
    .is("deleted_at", null)
    .in("status", ACTIVE_WORKLOAD_STATUSES);
  if (error) throw new AppError("INTERNAL_ERROR");

  let reassigned = 0;
  for (const lead of leads ?? []) {
    if (lead.status === "CONVERTED") continue;
    const previousOwner = lead.assigned_to_user_id as string | null;
    const { error: updateError } = await params.supabase
      .from("admission_leads")
      .update({
        assigned_to_user_id: params.toUserId,
        updated_by: params.actorUserId,
      })
      .eq("id", lead.id)
      .eq("institution_id", params.institutionId);
    if (updateError) throw new AppError("INTERNAL_ERROR");

    await params.supabase.from("admission_lead_assignment_events").insert({
      institution_id: params.institutionId,
      lead_id: lead.id,
      event_type: "LEAD_REASSIGNED",
      previous_owner_user_id: previousOwner,
      new_owner_user_id: params.toUserId,
      assignment_mode: null,
      reason: ADMISSIONS_STAFF_REMOVAL_REASON,
      performed_by: params.actorUserId,
    });

    const { recordCrmEvent } = await import("@/server/services/admissions/crm-events");
    await recordCrmEvent(params.supabase, {
      institutionId: params.institutionId,
      leadId: lead.id,
      eventType: "LEAD_REASSIGNED",
      performedBy: params.actorUserId,
      fromValue: previousOwner,
      toValue: params.toUserId,
      remarks: ADMISSIONS_STAFF_REMOVAL_REASON,
    });

    await writeAuditLog({
      institutionId: params.institutionId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: "LEAD_REASSIGNED",
      entityType: "ADMISSION_LEAD",
      entityId: lead.id,
      before: { assigned_to_user_id: previousOwner },
      after: {
        assigned_to_user_id: params.toUserId,
        reason: ADMISSIONS_STAFF_REMOVAL_REASON,
      },
      reason: ADMISSIONS_STAFF_REMOVAL_REASON,
    });
    reassigned += 1;
  }
  return reassigned;
}

async function reassignOwnedTasks(params: {
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
  institutionId: string;
  fromUserId: string;
  toUserId: string;
  actorUserId: string;
  actorRole: RoleCode;
}): Promise<number> {
  const { data: tasks, error } = await params.supabase
    .from("admission_crm_tasks")
    .select("id, assigned_to_user_id")
    .eq("institution_id", params.institutionId)
    .eq("assigned_to_user_id", params.fromUserId)
    .in("status", ADMISSION_CRM_TASK_OPEN_STATUSES);
  if (error) throw new AppError("INTERNAL_ERROR");

  let reassigned = 0;
  for (const task of tasks ?? []) {
    const previous = task.assigned_to_user_id as string;
    const { error: updateError } = await params.supabase
      .from("admission_crm_tasks")
      .update({
        assigned_to_user_id: params.toUserId,
        updated_by: params.actorUserId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", task.id)
      .eq("institution_id", params.institutionId);
    if (updateError) throw new AppError("INTERNAL_ERROR");

    await writeAuditLog({
      institutionId: params.institutionId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: "CRM_TASK_REASSIGNED",
      entityType: "ADMISSION_CRM_TASK",
      entityId: task.id,
      before: { assigned_to_user_id: previous },
      after: {
        assigned_to_user_id: params.toUserId,
        reason: ADMISSIONS_STAFF_REMOVAL_REASON,
      },
      reason: ADMISSIONS_STAFF_REMOVAL_REASON,
    });
    reassigned += 1;
  }
  return reassigned;
}

export type RemoveAdmissionsStaffResult = {
  removed: true;
  reassigned: {
    leads: number;
    tasks: number;
  };
  workBefore: AdmissionsStaffActiveWorkCounts;
};

/**
 * Removes Admissions membership only after optional reassignment of active work.
 * Never deletes global auth/app users or other module memberships.
 */
export async function removeAdmissionsStaffMembership(
  input: unknown,
  requestedInstitutionId?: string,
): Promise<RemoveAdmissionsStaffResult> {
  requireConfigured();
  const ctx = await requireAdmissionsSuperAdmin();
  const institutionId = resolveInstitutionId(
    ctx.session.user.institution_id,
    requestedInstitutionId,
  );
  const parsed = admissionsStaffRemoveSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const supabase = await createAuthenticatedServerClient();
  const membership = await loadMembershipOrThrow(supabase, institutionId, parsed.data.id);

  if (membership.user_id === ctx.session.user.id) {
    throw new AppError("FORBIDDEN", "You cannot change or remove your own Admissions membership.");
  }

  const workBefore = await getAdmissionsStaffActiveWork({ id: membership.id }, institutionId);
  const reassignToUserId = parsed.data.reassignToUserId;
  const actorRole = (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode;

  if (blockingWorkTotal(workBefore) > 0 && !reassignToUserId) {
    throw new AppError(
      "CONFLICT",
      "Unable to remove this staff member because they still own active Admissions work.",
      {
        fieldErrors: {
          assignedLeads: String(workBefore.assignedLeads),
          openFollowUps: String(workBefore.openFollowUps),
          openTasks: String(workBefore.openTasks),
          activePanelAssignments: String(workBefore.activePanelAssignments),
        },
      },
    );
  }

  const reassigned = { leads: 0, tasks: 0 };

  if (reassignToUserId) {
    if (reassignToUserId === membership.user_id) {
      throw new AppError("VALIDATION_ERROR", "Select a different staff member to receive the work.");
    }
    await assertAssigneeEligible(supabase, institutionId, reassignToUserId);

    reassigned.leads = await reassignOwnedLeads({
      supabase,
      institutionId,
      fromUserId: membership.user_id,
      toUserId: reassignToUserId,
      actorUserId: ctx.session.user.id,
      actorRole,
    });
    reassigned.tasks = await reassignOwnedTasks({
      supabase,
      institutionId,
      fromUserId: membership.user_id,
      toUserId: reassignToUserId,
      actorUserId: ctx.session.user.id,
      actorRole,
    });
  }

  const remaining = await getAdmissionsStaffActiveWork({ id: membership.id }, institutionId);
  if (blockingWorkTotal(remaining) > 0) {
    throw new AppError(
      "CONFLICT",
      "Unable to remove this staff member because they still own active Admissions work.",
      {
        fieldErrors: {
          assignedLeads: String(remaining.assignedLeads),
          openFollowUps: String(remaining.openFollowUps),
          openTasks: String(remaining.openTasks),
        },
      },
    );
  }

  const { error } = await supabase.rpc("remove_admissions_staff_membership", {
    p_membership_id: membership.id,
    p_reason: ADMISSIONS_STAFF_REMOVAL_REASON,
  });
  if (error) mapAdmissionsMembershipLifecycleError(error);

  return { removed: true, reassigned, workBefore };
}

export async function listAdmissionsStaffReassignmentTargets(
  excludeUserId?: string,
): Promise<AdmissionLeadEligibleCounsellor[]> {
  requireConfigured();
  const ctx = await requireAdmissionsSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const targets = await listEligibleAssignees(supabase, ctx.session.user.institution_id);
  if (!excludeUserId) return targets;
  return targets.filter((row) => row.id !== excludeUserId);
}

export { admissionsStaffActiveWorkTotal };
