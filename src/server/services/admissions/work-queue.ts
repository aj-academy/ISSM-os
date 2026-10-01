import "server-only";

import {
  isFirstContactSlaBreached,
  normalizeFirstContactSlaMinutes,
} from "@/lib/admissions/first-contact-sla";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { admissionWorkQueueQuerySchema, zodFieldErrors } from "@/lib/validation/admissions";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  countCrmTasksForWorkQueue,
  listCrmTasksForWorkQueue,
} from "@/server/services/admissions/crm-tasks";
import {
  countFollowupsForWorkQueue,
  listFollowups,
} from "@/server/services/admissions/lead-followups";
import {
  admissionLeadDisplayName,
  ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS,
  type AdmissionWorkQueueItem,
} from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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

/**
 * Merges scheduled follow-ups (any type, including CALL "callbacks") and CRM
 * tasks into a single, chronologically-sortable work queue view for the
 * requested scope (mine/team) and bucket (today/overdue/upcoming/completed).
 */
export async function getWorkQueue(input: unknown): Promise<AdmissionWorkQueueItem[]> {
  requireConfigured();
  await requireAdmissionsUser();
  const query = parseOrThrow(admissionWorkQueueQuerySchema, input);

  const includeFollowups = query.activityType === "ALL" || query.activityType === "FOLLOW_UP";
  const includeTasks = query.activityType === "ALL" || query.activityType === "TASK";

  const [followups, tasks] = await Promise.all([
    includeFollowups ? listFollowups(query) : Promise.resolve([]),
    includeTasks ? listCrmTasksForWorkQueue(query) : Promise.resolve([]),
  ]);

  const followupItems: AdmissionWorkQueueItem[] = followups.map((row) => ({
    id: row.id,
    activityType: "FOLLOW_UP",
    followUpType: row.follow_up_type,
    title: `${ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[row.follow_up_type]} · ${row.summary}`,
    status: row.status,
    dueAt: row.due_at,
    leadId: row.lead_id,
    leadNumber: row.lead_number ?? null,
    leadName:
      row.lead_first_name || row.lead_last_name
        ? admissionLeadDisplayName({
            first_name: row.lead_first_name ?? "",
            middle_name: row.lead_middle_name ?? null,
            last_name: row.lead_last_name ?? "",
          })
        : null,
    programmeCode: row.programme_code ?? null,
    programmeName: row.programme_name ?? null,
    ownerUserId: row.assigned_to_user_id ?? null,
    ownerName: null,
    createdAt: row.created_at,
  }));

  const taskItems: AdmissionWorkQueueItem[] = tasks.map((row) => ({
    id: row.id,
    activityType: "TASK",
    followUpType: null,
    title: row.title,
    status: row.status,
    dueAt: row.due_at,
    leadId: row.lead_id,
    leadNumber: row.lead_number ?? null,
    leadName:
      row.lead_first_name || row.lead_last_name
        ? admissionLeadDisplayName({
            first_name: row.lead_first_name ?? "",
            middle_name: row.lead_middle_name ?? null,
            last_name: row.lead_last_name ?? "",
          })
        : null,
    programmeCode: null,
    programmeName: null,
    ownerUserId: row.assigned_to_user_id,
    ownerName: row.assigned_to_name ?? null,
    createdAt: row.created_at,
  }));

  return [...followupItems, ...taskItems].sort((a, b) => {
    const aTime = a.dueAt ? new Date(a.dueAt).getTime() : Number.POSITIVE_INFINITY;
    const bTime = b.dueAt ? new Date(b.dueAt).getTime() : Number.POSITIVE_INFINITY;
    return aTime - bTime;
  });
}

export type AdmissionAwaitingFirstContactLead = {
  id: string;
  leadNumber: string | null;
  leadName: string;
  source: string;
  receivedAt: string;
  assignedToUserId: string | null;
  slaBreached: boolean;
};

/**
 * NEW leads (from any provider or manual entry) that nobody has contacted
 * yet. Surfaced on My Work so provider leads are actionable before any
 * follow-up exists. No due time is invented; when the institution configures
 * first_contact_sla_minutes, leads older than that are flagged.
 */
export async function listLeadsAwaitingFirstContact(
  scope: "MY" | "TEAM",
): Promise<{ items: AdmissionAwaitingFirstContactLead[]; slaMinutes: number | null }> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  let query = supabase
    .from("admission_leads")
    .select(
      "id, lead_number, first_name, middle_name, last_name, source, created_at, intake_received_at, assigned_to_user_id",
    )
    .eq("institution_id", institutionId)
    .eq("status", "NEW")
    .order("created_at", { ascending: true })
    .limit(50);
  if (scope === "MY" || !ctx.canManageLeadOps) {
    query = query.eq("assigned_to_user_id", ctx.session.user.id);
  }

  const [{ data, error }, { data: settings }] = await Promise.all([
    query,
    supabase
      .from("admission_lead_assignment_settings")
      .select("first_contact_sla_minutes")
      .eq("institution_id", institutionId)
      .maybeSingle(),
  ]);
  if (error) throw new AppError("INTERNAL_ERROR");

  const slaMinutes = normalizeFirstContactSlaMinutes(
    (settings as { first_contact_sla_minutes?: number | null } | null)?.first_contact_sla_minutes,
  );
  const now = Date.now();
  return {
    slaMinutes,
    items: (data ?? []).map((row) => {
      const receivedAt = (row.intake_received_at as string | null) ?? (row.created_at as string);
      return {
        id: row.id as string,
        leadNumber: (row.lead_number as string | null) ?? null,
        leadName: admissionLeadDisplayName({
          first_name: (row.first_name as string) ?? "",
          middle_name: (row.middle_name as string | null) ?? null,
          last_name: (row.last_name as string) ?? "",
        }),
        source: row.source as string,
        receivedAt,
        assignedToUserId: (row.assigned_to_user_id as string | null) ?? null,
        slaBreached: isFirstContactSlaBreached(receivedAt, slaMinutes, now),
      };
    }),
  };
}

export async function getWorkQueueCounts(
  scope: "MY" | "TEAM",
  filters: { counsellorId?: string; programmeId?: string; activityType?: "FOLLOW_UP" | "TASK" | "ALL" } = {},
) {
  requireConfigured();
  await requireAdmissionsUser();
  const activityType = filters.activityType ?? "ALL";
  const includeFollowups = activityType === "ALL" || activityType === "FOLLOW_UP";
  const includeTasks = activityType === "ALL" || activityType === "TASK";
  const buckets = ["TODAY", "OVERDUE", "UPCOMING", "COMPLETED"] as const;

  async function countBucket(bucket: (typeof buckets)[number]) {
    const query = { scope, bucket, ...filters };
    const [followupCount, taskCount] = await Promise.all([
      includeFollowups ? countFollowupsForWorkQueue(query) : Promise.resolve(0),
      includeTasks ? countCrmTasksForWorkQueue(query) : Promise.resolve(0),
    ]);
    return followupCount + taskCount;
  }

  const [today, overdue, upcoming, completed] = await Promise.all(
    buckets.map((bucket) => countBucket(bucket)),
  );
  return {
    TODAY: today,
    OVERDUE: overdue,
    UPCOMING: upcoming,
    COMPLETED: completed,
  };
}
