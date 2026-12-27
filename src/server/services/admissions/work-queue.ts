import "server-only";

import {
  deriveFirstContactOperationalState,
  isFirstContactSlaBreached,
  normalizeFirstContactSlaMinutes,
  type FirstContactOperationalState,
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
  countFollowupWorkQueueBuckets,
  listFollowups,
} from "@/server/services/admissions/lead-followups";
import {
  admissionLeadDisplayName,
  ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS,
  type AdmissionWorkQueueItem,
} from "@/types/admissions";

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

/**
 * Merges scheduled follow-ups (any type, including CALL "callbacks") and CRM
 * tasks into a single, chronologically-sortable work queue view for the
 * requested scope (mine/team) and bucket (today/overdue/upcoming/completed).
 */
export async function getWorkQueue(input: unknown, leadIds?: string[] | null): Promise<AdmissionWorkQueueItem[]> {
  requireConfigured();
  await requireAdmissionsUser();
  if (leadIds && leadIds.length === 0) return [];
  const query = parseOrThrow(admissionWorkQueueQuerySchema, input);

  const includeFollowups = query.activityType === "ALL" || query.activityType === "FOLLOW_UP";
  const includeTasks = query.activityType === "ALL" || query.activityType === "TASK";

  const [followups, tasks] = await Promise.all([
    includeFollowups ? listFollowups(query, leadIds) : Promise.resolve([]),
    includeTasks ? listCrmTasksForWorkQueue(query, leadIds) : Promise.resolve([]),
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
  /** Intake/created time (lead age). */
  receivedAt: string;
  /** Latest assignment clock used for assignment-response SLA. */
  assignedAt: string;
  assignedToUserId: string | null;
  slaBreached: boolean;
  operationalState: FirstContactOperationalState;
};

/**
 * Newly assigned / uncontacted NEW leads. Surfaced on My Work.
 * Assignment-response SLA clock = latest LEAD_ASSIGNED / LEAD_REASSIGNED /
 * ASSIGNMENT_ENGINE_APPLIED when present; otherwise intake/created time.
 * Channel opens and notes do not clear NEW (see logLeadChannelOpened).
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
    .is("deleted_at", null)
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

  const rows = data ?? [];
  const leadIds = rows.map((row) => row.id as string);
  const latestAssignmentByLead = new Map<string, string>();
  if (leadIds.length > 0) {
    const { data: assignmentRows } = await supabase
      .from("admission_lead_assignment_events")
      .select("lead_id, performed_at")
      .eq("institution_id", institutionId)
      .in("lead_id", leadIds)
      .in("event_type", ["LEAD_ASSIGNED", "LEAD_REASSIGNED", "ASSIGNMENT_ENGINE_APPLIED"])
      .order("performed_at", { ascending: false });
    for (const event of assignmentRows ?? []) {
      const leadId = event.lead_id as string;
      if (!latestAssignmentByLead.has(leadId)) {
        latestAssignmentByLead.set(leadId, event.performed_at as string);
      }
    }
  }

  const slaMinutes = normalizeFirstContactSlaMinutes(
    (settings as { first_contact_sla_minutes?: number | null } | null)?.first_contact_sla_minutes,
  );
  const now = Date.now();
  return {
    slaMinutes,
    items: rows.map((row) => {
      const receivedAt = (row.intake_received_at as string | null) ?? (row.created_at as string);
      const assignedToUserId = (row.assigned_to_user_id as string | null) ?? null;
      const assignedAt = latestAssignmentByLead.get(row.id as string) ?? receivedAt;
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
        assignedAt,
        assignedToUserId,
        slaBreached: isFirstContactSlaBreached(assignedAt, slaMinutes, now),
        operationalState: deriveFirstContactOperationalState({
          assignedToUserId,
          hasSuccessfulContact: false,
          clockStartedAt: assignedAt,
          slaMinutes,
          now,
        }),
      };
    }),
  };
}

export async function getWorkQueueCounts(
  scope: "MY" | "TEAM",
  filters: {
    counsellorId?: string;
    programmeId?: string;
    activityType?: "FOLLOW_UP" | "TASK" | "ALL";
    date?: string;
  } = {},
  leadIds?: string[] | null,
) {
  requireConfigured();
  await requireAdmissionsUser();
  if (leadIds && leadIds.length === 0) {
    return { TODAY: 0, OVERDUE: 0, UPCOMING: 0, COMPLETED: 0 };
  }
  const activityType = filters.activityType ?? "ALL";
  const includeFollowups = activityType === "ALL" || activityType === "FOLLOW_UP";
  const includeTasks = activityType === "ALL" || activityType === "TASK";
  const buckets = ["TODAY", "OVERDUE", "UPCOMING", "COMPLETED"] as const;

  const followupCounts = includeFollowups
    ? await countFollowupWorkQueueBuckets(
        {
          scope,
          counsellorId: filters.counsellorId,
          programmeId: filters.programmeId,
          date: filters.date,
        },
        leadIds,
      )
    : { TODAY: 0, OVERDUE: 0, UPCOMING: 0, COMPLETED: 0 };

  async function countTaskBucket(bucket: (typeof buckets)[number]) {
    if (!includeTasks) return 0;
    return countCrmTasksForWorkQueue({ scope, bucket, ...filters }, leadIds);
  }

  const [todayTasks, overdueTasks, upcomingTasks, completedTasks] = await Promise.all(
    buckets.map((bucket) => countTaskBucket(bucket)),
  );
  return {
    TODAY: followupCounts.TODAY + todayTasks,
    OVERDUE: followupCounts.OVERDUE + overdueTasks,
    UPCOMING: followupCounts.UPCOMING + upcomingTasks,
    COMPLETED: followupCounts.COMPLETED + completedTasks,
  };
}
