import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionCrmTaskIdSchema,
  admissionCrmTaskInputSchema,
  admissionCrmTaskListQuerySchema,
  admissionCrmTaskReassignSchema,
  admissionCrmTaskStatusSchema,
  admissionCrmTaskUpdateSchema,
  admissionWorkQueueQuerySchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  canAssignAdmissionsCrmTask,
  requireAdmissionsCrmWriter,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  isMissingCrmRpcError,
  recordCrmEvent,
  recordRequiredCrmEvent,
  throwMappedAdmissionsRpcError,
  type AdmissionLeadCrmEvent,
} from "@/server/services/admissions/crm-events";
import type { AdmissionCrmTask } from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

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

function mapWriteError(error: { message?: string; code?: string } | null, conflictMessage: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505") throw new AppError("CONFLICT", conflictMessage);
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions CRM task write failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function mapRpcError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN") || error?.code === "42501") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Task was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^.*ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions CRM task RPC failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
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
    entityType: "ADMISSION_CRM_TASK",
    entityId,
    before,
    after,
  });
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

const TASK_SELECT = `
  *,
  users!admission_crm_tasks_assigned_to_user_id_fkey ( full_name, email ),
  admission_leads ( lead_number, first_name, middle_name, last_name, deleted_at )
`;

/** Work-queue tasks must not surface archived leads; lead-less tasks remain visible. */
const TASK_WORK_QUEUE_SELECT = `
  *,
  users!admission_crm_tasks_assigned_to_user_id_fkey ( full_name, email ),
  admission_leads!admission_crm_tasks_lead_fkey ( lead_number, first_name, middle_name, last_name, deleted_at )
`;

/**
 * PostgREST rejects mixing local + embedded columns in a single `.or(...)`
 * (HTTP 400). Keep lead-less tasks and active-lead tasks via separate queries /
 * in-memory filtering instead of a mixed local/embedded or-filter.
 */
function isWorkQueueTaskLeadVisible(row: Record<string, unknown>): boolean {
  if (row.lead_id == null) return true;
  const lead = one(
    row.admission_leads as { deleted_at?: string | null } | { deleted_at?: string | null }[] | null,
  );
  return !lead?.deleted_at;
}

function mapTaskRow(row: Record<string, unknown>): AdmissionCrmTask {
  const assignee = one(
    row.users as { full_name: string; email: string } | { full_name: string; email: string }[] | null,
  );
  const lead = one(
    row.admission_leads as Record<string, unknown> | Record<string, unknown>[] | null,
  );
  const { users: _u, admission_leads: _l, ...rest } = row;
  return {
    ...(rest as AdmissionCrmTask),
    assigned_to_name: assignee?.full_name ?? null,
    assigned_to_email: assignee?.email ?? null,
    lead_number: (lead?.lead_number as string | undefined) ?? null,
    lead_first_name: (lead?.first_name as string | undefined) ?? null,
    lead_middle_name: (lead?.middle_name as string | null | undefined) ?? null,
    lead_last_name: (lead?.last_name as string | undefined) ?? null,
  };
}

export type CrmTaskMutationResult = AdmissionCrmTask & {
  crmEvents?: AdmissionLeadCrmEvent[];
  idempotentReplay?: boolean;
};

/** Creates a task. Assignee defaults to self; assigning to another user requires canManageLeadOps. */
export async function createCrmTask(
  input: unknown,
  clientInstitutionId: string,
): Promise<CrmTaskMutationResult> {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionCrmTaskInputSchema, input);
  const assignedToUserId = data.assignedToUserId || ctx.session.user.id;

  if (!canAssignAdmissionsCrmTask(ctx.canManageLeadOps, assignedToUserId, ctx.session.user.id)) {
    throw new AppError(
      "FORBIDDEN",
      "Only a manager can assign tasks to other counsellors.",
    );
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: rpcPayload, error: rpcError } = await supabase.rpc("admissions_crm_create_task", {
    p_lead_id: data.leadId ?? null,
    p_title: data.title,
    p_description: data.description ?? null,
    p_assigned_to_user_id: assignedToUserId,
    p_due_at: data.dueAt ? new Date(data.dueAt).toISOString() : null,
    p_client_request_id: data.clientRequestId ?? null,
  });
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const task = payload.task as AdmissionCrmTask;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    return {
      ...task,
      assigned_to_name:
        (payload.assigned_to_name as string | null | undefined) ?? task.assigned_to_name ?? null,
      crmEvents: crmEvent ? [crmEvent] : [],
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Lead was not found.",
      conflictMessage: "This task has already been created.",
      logContext: "Admissions create task RPC failed",
    });
  }

  if (data.leadId) {
    const { data: lead, error: leadError } = await supabase
      .from("admission_leads")
      .select("id")
      .eq("id", data.leadId)
      .eq("institution_id", ctx.session.user.institution_id)
      .is("deleted_at", null)
      .maybeSingle();
    if (leadError) throw new AppError("INTERNAL_ERROR");
    if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  }

  const { data: row, error } = await supabase
    .from("admission_crm_tasks")
    .insert({
      institution_id: ctx.session.user.institution_id,
      lead_id: data.leadId,
      title: data.title,
      description: data.description,
      assigned_to_user_id: assignedToUserId,
      due_at: data.dueAt,
      status: "OPEN",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to create task.");

  await audit(ctx.session, "CRM_TASK_CREATED", row!.id, null, {
    title: data.title,
    assigned_to_user_id: assignedToUserId,
  });
  const crmEvents: AdmissionLeadCrmEvent[] = [];
  if (data.leadId) {
    const ev = await recordRequiredCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: data.leadId,
      eventType: "TASK_CREATED",
      performedBy: ctx.session.user.id,
      taskId: row!.id,
      remarks: data.title,
    });
    crmEvents.push(ev);
  }
  return { ...(row as AdmissionCrmTask), crmEvents, idempotentReplay: false };
}

async function loadTaskOrThrow(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  id: string,
) {
  const { data, error } = await supabase
    .from("admission_crm_tasks")
    .select("*")
    .eq("id", id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Task was not found.");
  return data as AdmissionCrmTask;
}

export async function updateCrmTask(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionCrmTaskUpdateSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const before = await loadTaskOrThrow(supabase, ctx.session.user.institution_id, data.id);

  if (
    !canAssignAdmissionsCrmTask(ctx.canManageLeadOps, before.assigned_to_user_id, ctx.session.user.id)
  ) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }

  const { data: row, error } = await supabase
    .from("admission_crm_tasks")
    .update({
      title: data.title,
      description: data.description,
      due_at: data.dueAt,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update task.");

  await audit(ctx.session, "CRM_TASK_UPDATED", row!.id, { title: before.title }, {
    title: row!.title,
  });
  return row as AdmissionCrmTask;
}

export async function changeCrmTaskStatus(
  input: unknown,
  clientInstitutionId: string,
): Promise<CrmTaskMutationResult> {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionCrmTaskStatusSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: rpcPayload, error: rpcError } = await supabase.rpc(
    "admissions_crm_change_task_status",
    {
      p_task_id: data.id,
      p_status: data.status,
    },
  );
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const task = payload.task as AdmissionCrmTask;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    return {
      ...task,
      crmEvents: crmEvent ? [crmEvent] : [],
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Task was not found.",
      conflictMessage: "Task conflict.",
      logContext: "Admissions task status RPC failed",
    });
  }

  const before = await loadTaskOrThrow(supabase, ctx.session.user.institution_id, data.id);

  if (
    !canAssignAdmissionsCrmTask(ctx.canManageLeadOps, before.assigned_to_user_id, ctx.session.user.id)
  ) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (before.status === "COMPLETED" || before.status === "CANCELLED") {
    throw new AppError("VALIDATION_ERROR", "This task is already closed.");
  }

  const { data: row, error } = await supabase
    .from("admission_crm_tasks")
    .update({
      status: data.status,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
      ...(data.status === "COMPLETED"
        ? { completed_at: new Date().toISOString(), completed_by: ctx.session.user.id }
        : {}),
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update task status.");

  await audit(ctx.session, "CRM_TASK_STATUS_CHANGED", row!.id, { status: before.status }, {
    status: row!.status,
  });
  const crmEvents: AdmissionLeadCrmEvent[] = [];
  if (before.lead_id && data.status === "CANCELLED") {
    const ev = await recordRequiredCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: before.lead_id,
      eventType: "TASK_CANCELLED",
      performedBy: ctx.session.user.id,
      taskId: row!.id,
      remarks: before.title,
    });
    crmEvents.push(ev);
  }
  return { ...(row as AdmissionCrmTask), crmEvents };
}

export async function reassignCrmTask(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionCrmTaskReassignSchema, input);
  if (!ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "Only a manager can reassign tasks.");
  }
  const supabase = await createAuthenticatedServerClient();
  const before = await loadTaskOrThrow(supabase, ctx.session.user.institution_id, data.id);

  const { data: row, error } = await supabase
    .from("admission_crm_tasks")
    .update({
      assigned_to_user_id: data.assignedToUserId,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to reassign task.");

  await audit(
    ctx.session,
    "CRM_TASK_REASSIGNED",
    row!.id,
    { assigned_to_user_id: before.assigned_to_user_id },
    { assigned_to_user_id: row!.assigned_to_user_id },
  );
  return row as AdmissionCrmTask;
}

/** Idempotent complete via RPC — calling on an already-completed task returns the existing row. */
export async function completeCrmTask(input: unknown): Promise<CrmTaskMutationResult> {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  const { id } = parseOrThrow(admissionCrmTaskIdSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: rpcPayload, error: rpcError } = await supabase.rpc(
    "admissions_crm_complete_task",
    {
      p_task_id: id,
    },
  );
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const task = payload.task as AdmissionCrmTask;
    const staffName = (payload.staff_name as string | null | undefined) ?? null;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    return {
      ...task,
      assigned_to_name: task.assigned_to_name ?? staffName,
      crmEvents: crmEvent ? [crmEvent] : [],
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Task was not found.",
      conflictMessage: "Task conflict.",
      logContext: "Admissions complete task RPC failed",
    });
  }

  const { data: row, error } = await supabase.rpc("admissions_complete_crm_task", {
    p_task_id: id,
  });
  if (error) mapRpcError(error);

  await audit(ctx.session, "CRM_TASK_COMPLETED", id, null, { status: "COMPLETED" });
  const completedTask = row as AdmissionCrmTask;
  const crmEvents: AdmissionLeadCrmEvent[] = [];
  if (completedTask.lead_id) {
    const ev = await recordRequiredCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: completedTask.lead_id,
      eventType: "TASK_COMPLETED",
      performedBy: ctx.session.user.id,
      taskId: id,
      remarks: completedTask.title,
    });
    crmEvents.push(ev);
  }
  void recordCrmEvent;
  return { ...completedTask, crmEvents, idempotentReplay: false };
}

export async function cancelCrmTask(input: unknown, clientInstitutionId: string) {
  return changeCrmTaskStatus(
    { id: (input as { id: string }).id, status: "CANCELLED" },
    clientInstitutionId,
  );
}

export async function listCrmTasks(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionCrmTaskListQuerySchema, input);
  if (query.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  const supabase = await createAuthenticatedServerClient();

  let request = supabase
    .from("admission_crm_tasks")
    .select(TASK_SELECT)
    .eq("institution_id", ctx.session.user.institution_id)
    .order("due_at", { ascending: true, nullsFirst: false });

  if (query.scope === "MY") {
    request = request.eq("assigned_to_user_id", ctx.session.user.id);
  }
  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }
  if (query.leadId) {
    request = request.eq("lead_id", query.leadId);
  }

  const { data, error } = await request;
  if (error) {
    logger.error("Admissions CRM task list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapTaskRow(row as Record<string, unknown>));
}

/**
 * Lists tasks tied to a specific lead, regardless of scope. RLS already
 * restricts visible rows to the lead-ops manager or the task's assignee, so
 * no additional scope gate is needed here.
 */
export async function listTasksForLead(leadId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_crm_tasks")
    .select(TASK_SELECT)
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("due_at", { ascending: true, nullsFirst: false })
    .limit(200);
  if (error) {
    logger.error("Admissions CRM task lead list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapTaskRow(row as Record<string, unknown>));
}

/**
 * Lists tasks matching a work-queue bucket (today/overdue/upcoming/completed)
 * and scope (mine/team). Overdue = status OPEN/IN_PROGRESS and due_at < now.
 */
export async function listCrmTasksForWorkQueue(input: unknown, leadIds?: string[] | null) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionWorkQueueQuerySchema, input);
  if (query.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  if (leadIds && leadIds.length === 0) return [];
  const supabase = await createAuthenticatedServerClient();

  let request = supabase
    .from("admission_crm_tasks")
    .select(TASK_WORK_QUEUE_SELECT)
    .eq("institution_id", ctx.session.user.institution_id);
  if (leadIds && leadIds.length > 0) request = request.in("lead_id", [...new Set(leadIds)]);

  if (query.scope === "MY") {
    request = request.eq("assigned_to_user_id", ctx.session.user.id);
  } else if (query.counsellorId) {
    request = request.eq("assigned_to_user_id", query.counsellorId);
  }

  const now = new Date();
  const startOfDay = (date: Date) =>
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const endOfDay = (date: Date) =>
    new Date(startOfDay(date).getTime() + 24 * 60 * 60 * 1000 - 1);
  const targetDay = query.date ? new Date(query.date) : now;
  const todayStart = startOfDay(targetDay).toISOString();
  const todayEnd = endOfDay(targetDay).toISOString();

  if (query.bucket === "COMPLETED") {
    request = request.eq("status", "COMPLETED").order("completed_at", { ascending: false });
  } else if (query.bucket === "OVERDUE") {
    request = request
      .in("status", ["OPEN", "IN_PROGRESS"])
      .not("due_at", "is", null)
      .lt("due_at", now.toISOString())
      .order("due_at", { ascending: true });
  } else if (query.bucket === "UPCOMING") {
    request = request
      .in("status", ["OPEN", "IN_PROGRESS"])
      .not("due_at", "is", null)
      .gt("due_at", todayEnd)
      .order("due_at", { ascending: true });
  } else {
    request = request
      .in("status", ["OPEN", "IN_PROGRESS"])
      .not("due_at", "is", null)
      .gte("due_at", todayStart)
      .lte("due_at", todayEnd)
      .order("due_at", { ascending: true });
  }

  const { data, error } = await request;
  if (error) {
    logger.error("Admissions CRM task work-queue list failed", {
      code: error.code ?? "UNKNOWN",
      message: error.message,
      details: error.details,
    });
    throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
  }
  return (data ?? [])
    .filter((row) => isWorkQueueTaskLeadVisible(row as Record<string, unknown>))
    .map((row) => mapTaskRow(row as Record<string, unknown>));
}

export async function countCrmTasksForWorkQueue(input: unknown, leadIds?: string[] | null): Promise<number> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionWorkQueueQuerySchema, input);
  if (query.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  if (leadIds && leadIds.length === 0) return 0;
  const supabase = await createAuthenticatedServerClient();

  const now = new Date();
  const startOfDay = (date: Date) =>
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const endOfDay = (date: Date) =>
    new Date(startOfDay(date).getTime() + 24 * 60 * 60 * 1000 - 1);
  const targetDay = query.date ? new Date(query.date) : now;
  const todayStart = startOfDay(targetDay).toISOString();
  const todayEnd = endOfDay(targetDay).toISOString();

  type TaskCountBuilder = ReturnType<
    Awaited<ReturnType<typeof createAuthenticatedServerClient>>["from"]
  >;

  function applyScopeAndBucket(request: TaskCountBuilder, mode: "orphan" | "active_lead") {
    let next =
      mode === "orphan"
        ? request.select("id", { count: "exact", head: true }).is("lead_id", null)
        : request
            .select("id, admission_leads!admission_crm_tasks_lead_fkey!inner ( deleted_at )", {
              count: "exact",
              head: true,
            })
            .not("lead_id", "is", null)
            .is("admission_leads.deleted_at", null);

    next = next.eq("institution_id", ctx.session.user.institution_id);
    if (leadIds && leadIds.length > 0) next = next.in("lead_id", [...new Set(leadIds)]);
    if (query.scope === "MY") {
      next = next.eq("assigned_to_user_id", ctx.session.user.id);
    } else if (query.counsellorId) {
      next = next.eq("assigned_to_user_id", query.counsellorId);
    }

    if (query.bucket === "COMPLETED") {
      next = next.eq("status", "COMPLETED");
    } else if (query.bucket === "OVERDUE") {
      next = next
        .in("status", ["OPEN", "IN_PROGRESS"])
        .not("due_at", "is", null)
        .lt("due_at", now.toISOString());
    } else if (query.bucket === "UPCOMING") {
      next = next
        .in("status", ["OPEN", "IN_PROGRESS"])
        .not("due_at", "is", null)
        .gt("due_at", todayEnd);
    } else {
      next = next
        .in("status", ["OPEN", "IN_PROGRESS"])
        .not("due_at", "is", null)
        .gte("due_at", todayStart)
        .lte("due_at", todayEnd);
    }
    return next;
  }

  const [orphanRes, activeLeadRes] = await Promise.all([
    applyScopeAndBucket(supabase.from("admission_crm_tasks"), "orphan"),
    applyScopeAndBucket(supabase.from("admission_crm_tasks"), "active_lead"),
  ]);

  if (orphanRes.error || activeLeadRes.error) {
    const error = orphanRes.error ?? activeLeadRes.error;
    logger.error("Admissions CRM task work-queue count failed", {
      code: error?.code ?? "UNKNOWN",
      message: error?.message,
      details: error?.details,
      status: orphanRes.error ? orphanRes.status : activeLeadRes.status,
    });
    throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
  }
  return (orphanRes.count ?? 0) + (activeLeadRes.count ?? 0);
}
