import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { admissionWorkQueueQuerySchema, zodFieldErrors } from "@/lib/validation/admissions";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { listCrmTasksForWorkQueue } from "@/server/services/admissions/crm-tasks";
import { listFollowups } from "@/server/services/admissions/lead-followups";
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

export async function getWorkQueueCounts(
  scope: "MY" | "TEAM",
  filters: { counsellorId?: string; programmeId?: string; activityType?: "FOLLOW_UP" | "TASK" | "ALL" } = {},
) {
  requireConfigured();
  await requireAdmissionsUser();
  const buckets = ["TODAY", "OVERDUE", "UPCOMING", "COMPLETED"] as const;
  const counts = await Promise.all(
    buckets.map((bucket) => getWorkQueue({ scope, bucket, ...filters })),
  );
  return {
    TODAY: counts[0]!.length,
    OVERDUE: counts[1]!.length,
    UPCOMING: counts[2]!.length,
    COMPLETED: counts[3]!.length,
  };
}
