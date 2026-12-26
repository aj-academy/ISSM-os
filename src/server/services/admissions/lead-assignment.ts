import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionLeadBulkAssignSchema,
  admissionLeadReassignSchema,
  admissionsAssignmentHistoryQuerySchema,
  admissionsLeadAssignmentProgrammeRuleInputSchema,
  admissionsLeadAssignmentProgrammeRuleStatusSchema,
  admissionsLeadAssignmentSettingsUpdateSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsAssignLeads,
  requireAdmissionsLeadOpsManager,
  requireAdmissionsLeadsWriter,
  requireAdmissionsReassignLeads,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  ASSIGNMENT_ELIGIBLE_ROLE_CODES,
  findProgrammeRuleAssignee,
  listEligibleAssignees,
  pickLoadBalancedAssignee,
} from "@/server/services/admissions/lead-assignment-core";
import {
  ACTIVE_WORKLOAD_STATUSES,
  admissionLeadAuditSnapshot,
  type AdmissionLead,
  type AdmissionLeadAssignmentEvent,
  type AdmissionLeadAssignmentMode,
  type AdmissionLeadAssignmentProgrammeRuleListItem,
  type AdmissionLeadAssignmentSettings,
  type AdmissionLeadEligibleCounsellor,
  type AssignmentHistoryFilterOptions,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

export { ACTIVE_WORKLOAD_STATUSES };

const ELIGIBLE_ROLE_CODES = ASSIGNMENT_ELIGIBLE_ROLE_CODES;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

function mapRpcError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN") || error?.code === "42501") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_CONFLICT")) {
    throw new AppError("CONFLICT", "This lead is already assigned or unavailable.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^.*ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions lead assignment RPC failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function mapWriteError(error: { message?: string; code?: string } | null, conflictMessage: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505") throw new AppError("CONFLICT", conflictMessage);
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions lead assignment write failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_LEAD",
    entityId,
    before,
    after,
  });
}

// ---------------------------------------------------------------------------
// Assignment settings
// ---------------------------------------------------------------------------

export async function getAssignmentSettings(): Promise<AdmissionLeadAssignmentSettings> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_assignment_settings")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (data) return data as AdmissionLeadAssignmentSettings;
  return {
    institution_id: ctx.session.user.institution_id,
    mode: "MANUAL",
    fallback_mode: "MANUAL",
    updated_at: new Date(0).toISOString(),
    updated_by: null,
  };
}

export async function upsertAssignmentSettings(
  input: unknown,
): Promise<AdmissionLeadAssignmentSettings> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const data = parseOrThrow(admissionsLeadAssignmentSettingsUpdateSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_lead_assignment_settings")
    .upsert(
      {
        institution_id: ctx.session.user.institution_id,
        mode: data.mode,
        fallback_mode: data.fallbackMode,
        first_contact_sla_minutes: data.firstContactSlaMinutes,
        updated_by: ctx.session.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "institution_id" },
    )
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update assignment settings.");
  await audit(ctx.session, "LEAD_ASSIGNMENT_SETTINGS_UPDATED", ctx.session.user.institution_id, null, {
    mode: data.mode,
    fallback_mode: data.fallbackMode,
    first_contact_sla_minutes: data.firstContactSlaMinutes,
  });
  return row as AdmissionLeadAssignmentSettings;
}

// ---------------------------------------------------------------------------
// Programme / offering routing rules
// ---------------------------------------------------------------------------

const PROGRAMME_RULE_SELECT = `
  *,
  programmes ( code, name ),
  admission_program_offerings ( id, programmes ( code, name ) ),
  users!admission_lead_assignment_programme_rules_assignee_user_id_fkey ( full_name, email )
`;

function mapProgrammeRuleRow(
  row: Record<string, unknown>,
): AdmissionLeadAssignmentProgrammeRuleListItem {
  const programme = one(
    row.programmes as { code: string; name: string } | { code: string; name: string }[] | null,
  );
  const offering = one(
    row.admission_program_offerings as
      | { id: string; programmes: { code: string; name: string } | { code: string; name: string }[] | null }
      | {
          id: string;
          programmes: { code: string; name: string } | { code: string; name: string }[] | null;
        }[]
      | null,
  );
  const offeringProgramme = one(offering?.programmes ?? null);
  const assignee = one(
    row.users as { full_name: string; email: string } | { full_name: string; email: string }[] | null,
  );
  const { programmes: _p, users: _u, admission_program_offerings: _o, ...rest } = row;
  return {
    ...(rest as AdmissionLeadAssignmentProgrammeRuleListItem),
    programme_code: programme?.code ?? offeringProgramme?.code ?? null,
    programme_name: programme?.name ?? offeringProgramme?.name ?? null,
    offering_label: offeringProgramme ? `${offeringProgramme.code} · ${offeringProgramme.name}` : null,
    assignee_name: assignee?.full_name ?? null,
    assignee_email: assignee?.email ?? null,
  };
}

export async function listProgrammeAssignmentRules(): Promise<
  AdmissionLeadAssignmentProgrammeRuleListItem[]
> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_assignment_programme_rules")
    .select(PROGRAMME_RULE_SELECT)
    .eq("institution_id", ctx.session.user.institution_id)
    .order("created_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => mapProgrammeRuleRow(row as Record<string, unknown>));
}

export async function assertAssigneeEligible(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  assigneeUserId: string,
) {
  const { data, error } = await supabase
    .from("admissions_staff_memberships")
    .select("user_id, role_code, status, users!admissions_staff_memberships_user_id_fkey!inner ( id, status )")
    .eq("institution_id", institutionId)
    .eq("user_id", assigneeUserId)
    .eq("status", "ACTIVE")
    .in("role_code", ELIGIBLE_ROLE_CODES)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  const user = one(data?.users as { id: string; status: string } | { id: string; status: string }[] | null);
  if (!data || !user || user.status !== "ACTIVE") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Select an active Admissions Admin, Manager, or Counsellor from this institution.",
    );
  }
}

export async function upsertProgrammeAssignmentRule(
  input: unknown,
): Promise<AdmissionLeadAssignmentProgrammeRuleListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const data = parseOrThrow(admissionsLeadAssignmentProgrammeRuleInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  await assertAssigneeEligible(supabase, ctx.session.user.institution_id, data.assigneeUserId);

  const payload = {
    institution_id: ctx.session.user.institution_id,
    programme_id: data.admissionProgramOfferingId ? null : data.programmeId,
    admission_program_offering_id: data.admissionProgramOfferingId,
    assignee_user_id: data.assigneeUserId,
    status: "ACTIVE" as const,
    updated_by: ctx.session.user.id,
  };

  const query = data.id
    ? supabase
        .from("admission_lead_assignment_programme_rules")
        .update(payload)
        .eq("id", data.id)
        .eq("institution_id", ctx.session.user.institution_id)
        .select(PROGRAMME_RULE_SELECT)
        .single()
    : supabase
        .from("admission_lead_assignment_programme_rules")
        .insert({ ...payload, created_by: ctx.session.user.id })
        .select(PROGRAMME_RULE_SELECT)
        .single();

  const { data: row, error } = await query;
  if (error) {
    mapWriteError(
      error,
      "This programme or offering already has an active assignment rule.",
    );
  }
  await audit(ctx.session, "LEAD_ASSIGNMENT_RULE_SAVED", (row as { id: string }).id, null, payload);
  return mapProgrammeRuleRow(row as Record<string, unknown>);
}

export async function deactivateProgrammeAssignmentRule(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const data = parseOrThrow(admissionsLeadAssignmentProgrammeRuleStatusSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_lead_assignment_programme_rules")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update assignment rule.");
  await audit(ctx.session, "LEAD_ASSIGNMENT_RULE_STATUS_CHANGED", data.id, null, {
    status: data.status,
  });
  return row;
}

// ---------------------------------------------------------------------------
// Eligible counsellors
// ---------------------------------------------------------------------------

export async function listEligibleCounsellors(): Promise<AdmissionLeadEligibleCounsellor[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  return listEligibleAssignees(supabase, ctx.session.user.institution_id);
}

// ---------------------------------------------------------------------------
// Assignment resolution
// ---------------------------------------------------------------------------

export type ResolveAssigneeInput = {
  programmeId?: string | null;
  admissionProgramOfferingId?: string | null;
  preferredAssigneeId?: string | null;
};

const pickLoadBalanced = pickLoadBalancedAssignee;

/**
 * Resolves the assignee for a lead according to the institution's configured
 * assignment mode. Returns null when no automatic assignment applies (e.g.
 * MANUAL mode without a preferred assignee) — the caller should leave the
 * lead unassigned in that case.
 */
export async function resolveAssigneeForLead(
  input: ResolveAssigneeInput,
): Promise<{ assigneeUserId: string | null; mode: AdmissionLeadAssignmentMode }> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const settings = await getAssignmentSettings();

  if (settings.mode === "MANUAL") {
    return { assigneeUserId: input.preferredAssigneeId ?? null, mode: "MANUAL" };
  }

  if (settings.mode === "ROUND_ROBIN") {
    const eligible = await listEligibleCounsellors();
    if (eligible.length === 0) return { assigneeUserId: null, mode: "ROUND_ROBIN" };
    const { data, error } = await supabase.rpc("admissions_next_round_robin_assignee", {
      p_eligible_user_ids: eligible.map((c) => c.id),
    });
    if (error) mapRpcError(error);
    return { assigneeUserId: (data as string | null) ?? null, mode: "ROUND_ROBIN" };
  }

  if (settings.mode === "LOAD_BALANCED") {
    const eligible = await listEligibleCounsellors();
    const assigneeUserId = await pickLoadBalanced(supabase, institutionId, eligible);
    return { assigneeUserId, mode: "LOAD_BALANCED" };
  }

  // PROGRAMME_BASED
  const ruleAssignee = await findProgrammeRuleAssignee(
    supabase,
    institutionId,
    input.programmeId,
    input.admissionProgramOfferingId,
  );
  if (ruleAssignee) return { assigneeUserId: ruleAssignee, mode: "PROGRAMME_BASED" };

  if (settings.fallback_mode === "LOAD_BALANCED") {
    const eligible = await listEligibleCounsellors();
    const assigneeUserId = await pickLoadBalanced(supabase, institutionId, eligible);
    return { assigneeUserId, mode: "PROGRAMME_BASED" };
  }
  return { assigneeUserId: input.preferredAssigneeId ?? null, mode: "PROGRAMME_BASED" };
}

// ---------------------------------------------------------------------------
// Assignment application
// ---------------------------------------------------------------------------

export type ApplyAssignmentOptions = {
  preferredAssigneeId?: string | null;
  reason?: string | null;
  importBatchId?: string | null;
};

/**
 * Applies the assignment engine's decision to a lead.
 * - If the lead is currently unassigned, the resolved assignee is claimed
 *   atomically via `admissions_claim_unassigned_lead` (race-safe).
 * - If the lead already has an owner, this is a reassignment and requires
 *   lead-ops manager authority plus a reason (see reassignLead).
 */
export async function applyAssignmentToLead(
  leadId: string,
  mode: AdmissionLeadAssignmentMode,
  options: ApplyAssignmentOptions = {},
): Promise<AdmissionLead | null> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("*")
    .eq("id", leadId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");

  const { assigneeUserId } = await resolveAssigneeForLead({
    programmeId: lead.programme_id,
    admissionProgramOfferingId: lead.admission_program_offering_id,
    preferredAssigneeId: options.preferredAssigneeId,
  });

  if (!assigneeUserId) return null;

  await assertAssigneeEligible(supabase, institutionId, assigneeUserId);

  if (!lead.assigned_to_user_id) {
    const { data: row, error } = await supabase.rpc("admissions_claim_unassigned_lead", {
      p_lead_id: leadId,
      p_assignee_user_id: assigneeUserId,
    });
    if (error) mapRpcError(error);
    await supabase.from("admission_lead_assignment_events").insert({
      institution_id: institutionId,
      lead_id: leadId,
      event_type: "ASSIGNMENT_ENGINE_APPLIED",
      previous_owner_user_id: null,
      new_owner_user_id: assigneeUserId,
      assignment_mode: mode,
      reason: options.reason ?? null,
      import_batch_id: options.importBatchId ?? null,
      performed_by: ctx.session.user.id,
    });
    const { recordCrmEvent } = await import("@/server/services/admissions/crm-events");
    await recordCrmEvent(supabase, {
      institutionId,
      leadId,
      eventType: "LEAD_ASSIGNED",
      performedBy: ctx.session.user.id,
      toValue: assigneeUserId,
      remarks: options.reason ?? `Assignment engine (${mode}).`,
    });
    const claimed = row as AdmissionLead;
    await audit(ctx.session, "LEAD_ASSIGNED", leadId, admissionLeadAuditSnapshot(lead as AdmissionLead), {
      ...admissionLeadAuditSnapshot(claimed),
      assignment_mode: mode,
      engine: true,
    });
    return claimed;
  }

  if (assigneeUserId === lead.assigned_to_user_id) {
    return lead as AdmissionLead;
  }

  if (!ctx.canAssignLeads) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Global Super Admin or Admissions Admin can reassign a lead that already has an owner.",
    );
  }
  if (!options.reason) {
    throw new AppError("VALIDATION_ERROR", "A reason is required to reassign this lead.");
  }
  return reassignLead({
    leadId,
    assigneeUserId,
    reason: options.reason,
    mode,
    importBatchId: options.importBatchId ?? null,
  });
}

// ---------------------------------------------------------------------------
// Manual reassignment (managers only)
// ---------------------------------------------------------------------------

async function transferOpenLeadResponsibility(params: {
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
  institutionId: string;
  leadId: string;
  fromUserId: string | null;
  toUserId: string;
  actorUserId: string;
}) {
  // Open CRM tasks that still belong to the previous owner move with the lead.
  // Completed/cancelled history and authorship are preserved.
  if (!params.fromUserId || params.fromUserId === params.toUserId) return;
  await params.supabase
    .from("admission_crm_tasks")
    .update({
      assigned_to_user_id: params.toUserId,
      updated_by: params.actorUserId,
      updated_at: new Date().toISOString(),
    })
    .eq("institution_id", params.institutionId)
    .eq("lead_id", params.leadId)
    .eq("assigned_to_user_id", params.fromUserId)
    .in("status", ["OPEN", "IN_PROGRESS"]);
}

function extractOptionalActorUserId(input: unknown): string | null {
  if (!input || typeof input !== "object" || !("expectedActorUserId" in input)) {
    return null;
  }
  const raw = (input as { expectedActorUserId?: unknown }).expectedActorUserId;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed)
    ? trimmed
    : null;
}

async function reassignLeadInternal(params: {
  leadId: string;
  assigneeUserId: string;
  reason: string;
  mode?: AdmissionLeadAssignmentMode | null;
  importBatchId?: string | null;
  operationBatchId?: string | null;
  adminRemarks?: string | null;
  expectedPreviousOwnerUserId?: string | null;
  expectedActorUserId?: string | null;
}): Promise<AdmissionLead> {
  const ctx = await requireAdmissionsReassignLeads(params.expectedActorUserId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("*")
    .eq("id", params.leadId)
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  // Converted leads may be reassigned to transfer portfolio ownership (including the
  // linked application via DB trigger). Status stays CONVERTED; history is preserved.
  await assertAssigneeEligible(supabase, institutionId, params.assigneeUserId);

  const previousOwner = lead.assigned_to_user_id as string | null;
  if (
    params.expectedPreviousOwnerUserId !== undefined &&
    params.expectedPreviousOwnerUserId !== null &&
    previousOwner !== params.expectedPreviousOwnerUserId
  ) {
    throw new AppError(
      "CONFLICT",
      "This lead was reassigned by someone else. Refresh and try again.",
    );
  }

  if (previousOwner === params.assigneeUserId) {
    return lead as AdmissionLead;
  }

  // Optimistic concurrency: only update when ownership still matches the snapshot.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  let updateQuery: any = supabase
    .from("admission_leads")
    .update({ assigned_to_user_id: params.assigneeUserId, updated_by: ctx.session.user.id })
    .eq("id", params.leadId)
    .eq("institution_id", institutionId)
    .is("deleted_at", null);
  if (previousOwner === null) {
    updateQuery = updateQuery.is("assigned_to_user_id", null);
  } else {
    updateQuery = updateQuery.eq("assigned_to_user_id", previousOwner);
  }
  const { data: row, error } = await updateQuery.select("*").maybeSingle();
  if (error) mapWriteError(error, "Unable to reassign lead.");
  if (!row) {
    throw new AppError(
      "CONFLICT",
      "This lead was reassigned by someone else. Refresh and try again.",
    );
  }

  await transferOpenLeadResponsibility({
    supabase,
    institutionId,
    leadId: params.leadId,
    fromUserId: previousOwner,
    toUserId: params.assigneeUserId,
    actorUserId: ctx.session.user.id,
  });

  await supabase.from("admission_lead_assignment_events").insert({
    institution_id: institutionId,
    lead_id: params.leadId,
    event_type: "LEAD_REASSIGNED",
    previous_owner_user_id: previousOwner,
    new_owner_user_id: params.assigneeUserId,
    assignment_mode: params.mode ?? null,
    reason: params.reason,
    import_batch_id: params.importBatchId ?? null,
    operation_batch_id: params.operationBatchId ?? null,
    admin_remarks: params.adminRemarks ?? null,
    expected_previous_owner_user_id: params.expectedPreviousOwnerUserId ?? previousOwner,
    performed_by: ctx.session.user.id,
  });

  const { recordCrmEvent } = await import("@/server/services/admissions/crm-events");
  await recordCrmEvent(supabase, {
    institutionId,
    leadId: params.leadId,
    eventType: "LEAD_REASSIGNED",
    performedBy: ctx.session.user.id,
    fromValue: previousOwner,
    toValue: params.assigneeUserId,
    remarks: params.reason,
  });

  await audit(ctx.session, "LEAD_REASSIGNED", params.leadId, { assigned_to_user_id: previousOwner }, {
    assigned_to_user_id: params.assigneeUserId,
    reason: params.reason,
    operation_batch_id: params.operationBatchId ?? null,
    admin_remarks: params.adminRemarks ?? null,
  });

  return row as AdmissionLead;
}

/**
 * Public entry point for manager-driven reassignment: `{ leadId, newAssigneeUserId, reason }`.
 * Requires lead-ops manager authority and a written reason; emits a LEAD_REASSIGNED event.
 */
export async function reassignLead(input: unknown): Promise<AdmissionLead> {
  requireConfigured();
  const data = parseOrThrow(admissionLeadReassignSchema, input);
  const updated = await reassignLeadInternal({
    leadId: data.leadId,
    assigneeUserId: data.newAssigneeUserId,
    reason: data.reason,
    adminRemarks: data.adminRemarks ?? null,
    expectedPreviousOwnerUserId: data.expectedPreviousOwnerUserId ?? null,
    expectedActorUserId: data.expectedActorUserId ?? null,
  });
  const { flushNotificationsForAggregateBestEffort, scheduleDurableNotificationFlush } =
    await import("@/server/services/notifications/admissions-events");
  await scheduleDurableNotificationFlush(() =>
    flushNotificationsForAggregateBestEffort(updated.institution_id, updated.id),
  );
  return updated;
}

// ---------------------------------------------------------------------------
// Bulk assignment (managers only)
// ---------------------------------------------------------------------------

export type BulkAssignResult = {
  assigned: number;
  skipped: Array<{ leadId: string; reason: string }>;
};

export async function bulkAssignLeads(input: unknown): Promise<BulkAssignResult> {
  requireConfigured();
  const ctx = await requireAdmissionsAssignLeads(extractOptionalActorUserId(input));
  const data = parseOrThrow(admissionLeadBulkAssignSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const operationBatchId = crypto.randomUUID();
  const operatorReason = data.reason?.trim() || null;

  if (data.assigneeUserId) {
    await assertAssigneeEligible(supabase, institutionId, data.assigneeUserId);
  }

  // Fresh ownership snapshot — never trust the client for reason gating.
  const { data: ownershipRows, error: ownershipError } = await supabase
    .from("admission_leads")
    .select("id, assigned_to_user_id, status")
    .eq("institution_id", institutionId)
    .in("id", data.leadIds);
  if (ownershipError) throw new AppError("INTERNAL_ERROR");

  const ownershipById = new Map(
    (ownershipRows ?? []).map((row) => [
      row.id as string,
      {
        assignedToUserId: (row.assigned_to_user_id as string | null) ?? null,
        status: row.status as string,
      },
    ]),
  );

  const needsReassignmentReason = data.leadIds.some((leadId) => {
    const row = ownershipById.get(leadId);
    if (!row || row.status === "CONVERTED") return false;
    if (!row.assignedToUserId) return false;
    if (data.assigneeUserId && row.assignedToUserId === data.assigneeUserId) return false;
    // Owned lead will move (explicit assignee differs, or engine may reassign).
    return true;
  });

  if (needsReassignmentReason && !operatorReason) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A reason is required when reassigning one or more leads.",
    );
  }

  const firstAssignReason = operatorReason ?? "System: bulk first assignment.";
  const result: BulkAssignResult = { assigned: 0, skipped: [] };
  const assignedCountsByUser: Record<string, number> = {};
  const reassignedCountsByUser: Record<string, number> = {};
  const removedCountsByUser: Record<string, number> = {};

  for (const leadId of data.leadIds) {
    try {
      const { data: lead, error: leadError } = await supabase
        .from("admission_leads")
        .select("id, institution_id, status, assigned_to_user_id, programme_id, admission_program_offering_id")
        .eq("id", leadId)
        .eq("institution_id", institutionId)
        .maybeSingle();
      if (leadError) throw new AppError("INTERNAL_ERROR");
      if (!lead) {
        result.skipped.push({ leadId, reason: "Lead not found." });
        continue;
      }
      let assigneeUserId = data.assigneeUserId ?? null;
      let mode: AdmissionLeadAssignmentMode | null = null;
      if (!assigneeUserId && data.useEngine) {
        const resolved = await resolveAssigneeForLead({
          programmeId: lead.programme_id,
          admissionProgramOfferingId: lead.admission_program_offering_id,
        });
        assigneeUserId = resolved.assigneeUserId;
        mode = resolved.mode;
      }
      if (!assigneeUserId) {
        result.skipped.push({ leadId, reason: "No eligible assignee could be resolved." });
        continue;
      }

      if (!lead.assigned_to_user_id) {
        const { data: claimedRow, error } = await supabase.rpc("admissions_claim_unassigned_lead", {
          p_lead_id: leadId,
          p_assignee_user_id: assigneeUserId,
        });
        if (error) throw error;
        await supabase.from("admission_lead_assignment_events").insert({
          institution_id: institutionId,
          lead_id: leadId,
          event_type: "LEAD_ASSIGNED",
          previous_owner_user_id: null,
          new_owner_user_id: assigneeUserId,
          assignment_mode: mode,
          reason: firstAssignReason,
          admin_remarks: data.adminRemarks ?? null,
          operation_batch_id: operationBatchId,
          performed_by: ctx.session.user.id,
        });
        const claimed = (Array.isArray(claimedRow) ? claimedRow[0] : claimedRow) as AdmissionLead | null;
        await audit(
          ctx.session,
          "LEAD_ASSIGNED",
          leadId,
          admissionLeadAuditSnapshot(lead as AdmissionLead),
          {
            ...(claimed
              ? admissionLeadAuditSnapshot(claimed)
              : { assigned_to_user_id: assigneeUserId }),
            assignment_mode: mode,
            bulk: true,
            reason: firstAssignReason,
            operation_batch_id: operationBatchId,
            admin_remarks: data.adminRemarks ?? null,
          },
        );
        result.assigned += 1;
        assignedCountsByUser[assigneeUserId] = (assignedCountsByUser[assigneeUserId] ?? 0) + 1;
        continue;
      }

      if (lead.assigned_to_user_id === assigneeUserId) {
        result.assigned += 1;
        continue;
      }

      if (!operatorReason) {
        // Defense in depth if ownership changed after the pre-check.
        result.skipped.push({
          leadId,
          reason: "A reason is required when reassigning one or more leads.",
        });
        continue;
      }

      const previousOwnerId = lead.assigned_to_user_id as string;
      await reassignLeadInternal({
        leadId,
        assigneeUserId,
        reason: operatorReason,
        mode,
        operationBatchId,
        adminRemarks: data.adminRemarks ?? null,
        expectedPreviousOwnerUserId: data.fromCounsellorUserId ?? previousOwnerId,
        expectedActorUserId: data.expectedActorUserId ?? null,
      });
      result.assigned += 1;
      reassignedCountsByUser[assigneeUserId] =
        (reassignedCountsByUser[assigneeUserId] ?? 0) + 1;
      if (previousOwnerId && previousOwnerId !== assigneeUserId) {
        removedCountsByUser[previousOwnerId] =
          (removedCountsByUser[previousOwnerId] ?? 0) + 1;
      }
    } catch (error) {
      const message = error instanceof AppError ? error.safeMessage : "Unable to assign this lead.";
      result.skipped.push({ leadId, reason: message });
    }
  }

  await audit(ctx.session, "LEAD_BULK_ASSIGNED", institutionId, null, {
    total: data.leadIds.length,
    assigned: result.assigned,
    skipped: result.skipped.length,
    operation_batch_id: operationBatchId,
    reason: operatorReason ?? firstAssignReason,
  });

  if (result.assigned > 0) {
    const { scheduleDurableNotificationFlush } = await import(
      "@/server/services/notifications/admissions-events"
    );
    await scheduleDurableNotificationFlush(async () => {
      const { notifyBulkLeadAssignmentSummary } = await import(
        "@/server/services/notifications/lead-operational-notifications"
      );
      await notifyBulkLeadAssignmentSummary({
        institutionId,
        operationBatchId,
        actorUserId: ctx.session.user.id,
        assignedCountsByUser,
        reassignedCountsByUser,
        removedCountsByUser,
      });
    });
  }

  return result;
}

// ---------------------------------------------------------------------------
// Assignment & Reassignment history
// ---------------------------------------------------------------------------

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = error.message ?? "";
  return (
    code === "PGRST202" ||
    code === "42883" ||
    /could not find the function|function .* does not exist|unknown rpc/i.test(msg)
  );
}

export async function listAssignmentEvents(leadId: string): Promise<AdmissionLeadAssignmentEvent[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leadId)) {
    throw new AppError("VALIDATION_ERROR", "Select a valid lead.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("assigned_to_user_id")
    .eq("id", leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  const { assertCanAccessAssignedLead } = await import("@/server/services/admissions/lead-access");
  assertCanAccessAssignedLead(ctx, (lead.assigned_to_user_id as string | null) ?? null);

  // Prefer server-side RPC so counsellors also receive resolved same-institution staff names
  // for leads currently visible to them without widening public.users RLS.
  const rpcResult = await supabase.rpc("admissions_list_lead_assignment_events", {
    p_lead_id: leadId,
  });
  if (!rpcResult.error && Array.isArray(rpcResult.data)) {
    return rpcResult.data as AdmissionLeadAssignmentEvent[];
  }
  if (rpcResult.error && !isMissingRpcError(rpcResult.error)) {
    mapRpcError(rpcResult.error);
  }

  const { data, error } = await supabase
    .from("admission_lead_assignment_events")
    .select(
      `*,
      performer:users!admission_lead_assignment_events_performed_by_fkey ( full_name ),
      previous_owner:users!admission_lead_assignment_events_previous_owner_user_id_fkey ( full_name ),
      new_owner:users!admission_lead_assignment_events_new_owner_user_id_fkey ( full_name )`,
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("performed_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => {
    const performer = one(row.performer as { full_name: string } | { full_name: string }[] | null);
    const previousOwner = one(
      row.previous_owner as { full_name: string } | { full_name: string }[] | null,
    );
    const newOwner = one(row.new_owner as { full_name: string } | { full_name: string }[] | null);
    const { performer: _perf, previous_owner: _prev, new_owner: _new, ...rest } = row as Record<
      string,
      unknown
    >;
    return {
      ...(rest as AdmissionLeadAssignmentEvent),
      performed_by_name: performer?.full_name ?? null,
      previous_owner_name: previousOwner?.full_name ?? null,
      new_owner_name: newOwner?.full_name ?? null,
    };
  });
}

export type AssignmentHistoryPageResult = {
  rows: AdmissionLeadAssignmentEvent[];
  total: number;
  page: number;
  pageSize: number;
};

/**
 * Server-side filtered, paginated assignment & reassignment history.
 * - Admin / Manager: institution-wide scope.
 * - Counsellor / non-lead-ops reader: strictly leads currently assigned to the caller.
 * - Vendor users: denied.
 */
export async function listAssignmentHistoryPage(
  input: unknown = {},
): Promise<AssignmentHistoryPageResult> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (ctx.admissionsRole === "VENDOR_USER") {
    throw new AppError("FORBIDDEN", "Vendor users cannot access assignment history.");
  }
  const query = parseOrThrow(admissionsAssignmentHistoryQuerySchema, input);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const { resolveInstitutionDateRange } = await import(
    "@/lib/admissions/institution-date-range"
  );
  const timeZone = await getInstitutionTimezone(institutionId).catch(() => "Asia/Kolkata");
  const dateRange =
    query.historyDateFrom || query.historyDateTo
      ? resolveInstitutionDateRange({
          preset: "CUSTOM",
          customFrom: query.historyDateFrom || null,
          customTo: query.historyDateTo || null,
          timeZone,
        })
      : { fromIso: null, toIso: null };

  const rpcArgs = {
    p_page: query.page,
    p_page_size: query.pageSize,
    p_reassignment_status: query.reassignmentStatus,
    p_previous_owner_user_id: query.previousAssigneeId || null,
    p_new_owner_user_id: query.newAssigneeId || null,
    p_performed_by: query.reassignedById || null,
    p_date_from: dateRange.fromIso,
    p_date_to: dateRange.toIso,
    p_source: query.historySource !== "ALL" ? query.historySource : null,
    p_programme_id: query.historyProgrammeId || null,
    p_search: query.search || null,
  };

  const rpcResult = await supabase.rpc("admissions_list_assignment_history", rpcArgs);
  if (!rpcResult.error && Array.isArray(rpcResult.data)) {
    const rawRows = rpcResult.data as Array<
      AdmissionLeadAssignmentEvent & { total_count?: number | string | null }
    >;
    const total = rawRows.length > 0 ? Number(rawRows[0]?.total_count ?? 0) : 0;

    // If requested page exceeded total pages (0 rows returned for page > 1), probe page 1
    // to determine exact total and clamp cleanly without generating an empty page.
    if (rawRows.length === 0 && query.page > 1) {
      const probe = await supabase.rpc("admissions_list_assignment_history", {
        ...rpcArgs,
        p_page: 1,
        p_page_size: 1,
      });
      if (!probe.error && Array.isArray(probe.data) && probe.data.length > 0) {
        const probeTotal = Number(
          (probe.data[0] as { total_count?: number | string | null })?.total_count ?? 0,
        );
        const totalPages = Math.max(1, Math.ceil(probeTotal / query.pageSize));
        const clampedPage = Math.min(query.page, totalPages);
        const clamped = await supabase.rpc("admissions_list_assignment_history", {
          ...rpcArgs,
          p_page: clampedPage,
        });
        if (!clamped.error && Array.isArray(clamped.data)) {
          const clampedRows = (
            clamped.data as Array<
              AdmissionLeadAssignmentEvent & { total_count?: number | string | null }
            >
          ).map(({ total_count: _tc, ...rest }) => rest);
          return {
            rows: clampedRows,
            total: probeTotal,
            page: clampedPage,
            pageSize: query.pageSize,
          };
        }
      }
      return { rows: [], total: 0, page: 1, pageSize: query.pageSize };
    }

    const rows = rawRows.map(({ total_count: _tc, ...rest }) => rest);
    return {
      rows,
      total,
      page: total === 0 ? 1 : query.page,
      pageSize: query.pageSize,
    };
  }

  if (rpcResult.error && !isMissingRpcError(rpcResult.error)) {
    logger.error("Failed to load assignment history via RPC", { code: rpcResult.error.code });
    mapRpcError(rpcResult.error);
  }

  // Fallback path (pre-migration or in-memory test client): RLS-enforced query with identical filters.
  const { isCounsellorLeadScoped } = await import("@/server/services/admissions/lead-access");
  const counsellorScoped = isCounsellorLeadScoped(ctx);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  let base: any = supabase
    .from("admission_lead_assignment_events")
    .select(
      `id, institution_id, lead_id, operation_batch_id, event_type, performed_at, reason, admin_remarks, performed_by, previous_owner_user_id, new_owner_user_id,
      performer:users!admission_lead_assignment_events_performed_by_fkey ( full_name ),
      previous_owner:users!admission_lead_assignment_events_previous_owner_user_id_fkey ( full_name ),
      new_owner:users!admission_lead_assignment_events_new_owner_user_id_fkey ( full_name ),
      lead:admission_leads!admission_lead_assignment_events_lead_fkey!inner (
        lead_number, first_name, middle_name, last_name, source, programme_id, assigned_to_user_id, deleted_at,
        programmes ( code, name )
      )`,
    )
    .eq("institution_id", institutionId)
    .in("event_type", ["LEAD_ASSIGNED", "LEAD_REASSIGNED", "ASSIGNMENT_ENGINE_APPLIED"])
    .order("performed_at", { ascending: false })
    .limit(500);

  if (query.previousAssigneeId) base = base.eq("previous_owner_user_id", query.previousAssigneeId);
  if (query.reassignedById) base = base.eq("performed_by", query.reassignedById);
  if (dateRange.fromIso) base = base.gte("performed_at", dateRange.fromIso);
  if (dateRange.toIso) base = base.lte("performed_at", dateRange.toIso);

  const { data, error } = await base;
  if (error) {
    logger.error("Failed to load assignment history fallback", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const mapped: AdmissionLeadAssignmentEvent[] = [];
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const lead = one(
      row.lead as
        | {
            lead_number: string;
            first_name: string;
            middle_name?: string | null;
            last_name: string | null;
            source?: string | null;
            programme_id?: string | null;
            assigned_to_user_id?: string | null;
            deleted_at?: string | null;
            programmes?: { code: string; name: string } | { code: string; name: string }[] | null;
          }
        | null,
    );
    if (lead?.deleted_at) continue;
    if (counsellorScoped && lead?.assigned_to_user_id !== ctx.session.user.id) continue;

    const isReassignment =
      row.event_type === "LEAD_REASSIGNED" || Boolean(row.previous_owner_user_id);
    const isUnassigned = !row.new_owner_user_id;
    const isInitial = !isReassignment && !isUnassigned;

    if (query.reassignmentStatus === "REASSIGNED" && !isReassignment) continue;
    if (query.reassignmentStatus === "INITIAL_ASSIGNED" && !isInitial) continue;
    if (query.reassignmentStatus === "UNASSIGNED" && !isUnassigned) continue;

    if (
      query.newAssigneeId &&
      row.new_owner_user_id !== query.newAssigneeId &&
      lead?.assigned_to_user_id !== query.newAssigneeId
    ) {
      continue;
    }
    if (
      query.historySource !== "ALL" &&
      (lead?.source ?? "").toUpperCase() !== query.historySource
    ) {
      continue;
    }
    if (query.historyProgrammeId && lead?.programme_id !== query.historyProgrammeId) {
      continue;
    }

    const performer = one(row.performer as { full_name: string } | { full_name: string }[] | null);
    const previousOwner = one(
      row.previous_owner as { full_name: string } | { full_name: string }[] | null,
    );
    const newOwner = one(row.new_owner as { full_name: string } | { full_name: string }[] | null);
    const prog = one(lead?.programmes ?? null);
    const leadName = lead
      ? [lead.first_name, lead.middle_name, lead.last_name].filter(Boolean).join(" ")
      : null;

    if (query.search) {
      const needle = query.search.toLowerCase();
      const hay = [
        leadName,
        lead?.lead_number,
        row.reason as string | null,
        row.admin_remarks as string | null,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(needle)) continue;
    }

    const { performer: _perf, previous_owner: _prev, new_owner: _new, lead: _ld, ...rest } = row;
    mapped.push({
      ...(rest as AdmissionLeadAssignmentEvent),
      performed_by_name: performer?.full_name ?? null,
      previous_owner_name: previousOwner?.full_name ?? null,
      new_owner_name: newOwner?.full_name ?? null,
      lead_number: lead?.lead_number ?? null,
      lead_name: leadName,
      lead_source: lead?.source ?? null,
      lead_programme_id: lead?.programme_id ?? null,
      lead_programme_code: prog?.code ?? null,
      lead_programme_name: prog?.name ?? null,
      lead_current_owner_user_id: lead?.assigned_to_user_id ?? null,
    });
  }

  const total = mapped.length;
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const effectivePage = total === 0 ? 1 : Math.min(query.page, totalPages);
  const start = (effectivePage - 1) * query.pageSize;
  return {
    rows: mapped.slice(start, start + query.pageSize),
    total,
    page: effectivePage,
    pageSize: query.pageSize,
  };
}

/**
 * Dynamic filter options derived from actual authorized DB history records.
 * Never hard-codes sources, programmes, or staff lists.
 */
export async function getAssignmentHistoryFilterOptions(): Promise<AssignmentHistoryFilterOptions> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (ctx.admissionsRole === "VENDOR_USER") {
    throw new AppError("FORBIDDEN", "Vendor users cannot access assignment history.");
  }
  const supabase = await createAuthenticatedServerClient();
  const rpcResult = await supabase.rpc("admissions_assignment_history_filter_options");
  if (!rpcResult.error && rpcResult.data && typeof rpcResult.data === "object") {
    const payload = rpcResult.data as Partial<AssignmentHistoryFilterOptions>;
    return {
      previousAssignees: Array.isArray(payload.previousAssignees) ? payload.previousAssignees : [],
      newAssignees: Array.isArray(payload.newAssignees) ? payload.newAssignees : [],
      reassignedBy: Array.isArray(payload.reassignedBy) ? payload.reassignedBy : [],
      sources: Array.isArray(payload.sources) ? payload.sources : [],
      programmes: Array.isArray(payload.programmes) ? payload.programmes : [],
    };
  }
  if (rpcResult.error && !isMissingRpcError(rpcResult.error)) {
    logger.warn("Assignment history filter options RPC failed", { code: rpcResult.error.code });
  }
  return {
    previousAssignees: [],
    newAssignees: [],
    reassignedBy: [],
    sources: [],
    programmes: [],
  };
}

export async function listRecentAssignmentHistory(
  limit = 100,
  eventType?: "LEAD_ASSIGNED" | "LEAD_REASSIGNED",
): Promise<AdmissionLeadAssignmentEvent[]> {
  requireConfigured();
  await requireAdmissionsLeadOpsManager();
  const reassignmentStatus =
    eventType === "LEAD_REASSIGNED"
      ? "REASSIGNED"
      : eventType === "LEAD_ASSIGNED"
        ? "INITIAL_ASSIGNED"
        : "ALL";
  const page = await listAssignmentHistoryPage({
    page: 1,
    pageSize: Math.min(Math.max(limit, 1), 100),
    reassignmentStatus,
  });
  return page.rows;
}
