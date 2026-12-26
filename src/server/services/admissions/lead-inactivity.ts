import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { zodFieldErrors } from "@/lib/validation/admissions";
import {
  requireAdmissionsLeadOpsManager,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { z } from "zod";

const INACTIVITY_DAY_OPTIONS = [3, 7, 10, 15] as const;

const inactivityQuerySchema = z
  .object({
    days: z.coerce.number().refine((value) => (INACTIVITY_DAY_OPTIONS as readonly number[]).includes(value), {
      message: "Select 3, 7, 10, or 15 days.",
    }),
    counsellorUserId: z.string().uuid().optional().nullable(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export type LeadInactivityClassification =
  | "NO_ACTION_SINCE_ASSIGNMENT"
  | "CONTACT_NO_PROGRESS"
  | "FOLLOW_UP_OVERDUE"
  | "SCHEDULED_FUTURE_FOLLOW_UP"
  | "RECENTLY_PROGRESSED";

export type InactiveLeadRow = {
  id: string;
  lead_number: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  status: string;
  assigned_to_user_id: string | null;
  assigned_to_name: string | null;
  assigned_at: string | null;
  last_activity_at: string | null;
  next_follow_up_at: string | null;
  open_followup_count: number;
  overdue_followup_count: number;
  inactivity_days: number;
  classification: LeadInactivityClassification;
};

export type CounsellorInactivityCount = {
  counsellorUserId: string;
  counsellorName: string;
  inactiveCount: number;
};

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

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function daysBetween(fromIso: string, to: Date): number {
  const from = new Date(fromIso).getTime();
  if (Number.isNaN(from)) return 0;
  return Math.floor((to.getTime() - from) / (24 * 60 * 60 * 1000));
}

async function resolveInactivityThresholdDays(
  ctx: AdmissionsAccessContext,
  requestedDays: number,
): Promise<number> {
  const supabase = await createAuthenticatedServerClient();
  const { data } = await supabase
    .from("admission_lead_assignment_settings")
    .select("inactivity_threshold_days")
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (
    data?.inactivity_threshold_days &&
    (INACTIVITY_DAY_OPTIONS as readonly number[]).includes(data.inactivity_threshold_days)
  ) {
    // Requested filter still wins for the admin view; settings only supply default.
    void requestedDays;
  }
  return requestedDays;
}

function classifyLead(input: {
  assignedAt: string | null;
  lastActivityAt: string | null;
  nextFollowUpAt: string | null;
  overdueFollowups: number;
  now: Date;
  thresholdDays: number;
}): LeadInactivityClassification {
  const { assignedAt, lastActivityAt, nextFollowUpAt, overdueFollowups, now, thresholdDays } = input;
  if (nextFollowUpAt && new Date(nextFollowUpAt).getTime() > now.getTime()) {
    return "SCHEDULED_FUTURE_FOLLOW_UP";
  }
  if (overdueFollowups > 0) return "FOLLOW_UP_OVERDUE";
  if (lastActivityAt && daysBetween(lastActivityAt, now) < thresholdDays) {
    return "RECENTLY_PROGRESSED";
  }
  if (
    assignedAt &&
    (!lastActivityAt || new Date(lastActivityAt).getTime() <= new Date(assignedAt).getTime() + 1000)
  ) {
    return "NO_ACTION_SINCE_ASSIGNMENT";
  }
  return "CONTACT_NO_PROGRESS";
}

/**
 * Admin-only inactivity portfolio. Never auto-reassigns.
 * Excludes leads with a future scheduled follow-up from the "inactive" actionable set
 * unless they also have overdue open follow-ups (those stay visible as FOLLOW_UP_OVERDUE).
 */
export async function listInactiveAssignedLeads(input: unknown): Promise<{
  rows: InactiveLeadRow[];
  total: number;
  page: number;
  pageSize: number;
  days: number;
  byCounsellor: CounsellorInactivityCount[];
}> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const query = parseOrThrow(inactivityQuerySchema, input);
  const days = await resolveInactivityThresholdDays(ctx, query.days);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const now = new Date();
  const cutoffIso = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  const openStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  let leadQuery: any = supabase
    .from("admission_leads")
    .select(
      `id, lead_number, first_name, middle_name, last_name, status, assigned_to_user_id, updated_at, next_follow_up_at, created_at,
       users!admission_leads_assigned_to_user_id_fkey ( full_name )`,
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .in("status", openStatuses)
    .not("assigned_to_user_id", "is", null)
    .lt("updated_at", cutoffIso)
    .order("updated_at", { ascending: true });

  if (query.counsellorUserId) {
    leadQuery = leadQuery.eq("assigned_to_user_id", query.counsellorUserId);
  }

  const from = (query.page - 1) * query.pageSize;
  const { data, error, count } = await leadQuery.range(from, from + query.pageSize - 1);
  if (error) throw new AppError("INTERNAL_ERROR");

  const leads = (data ?? []) as Array<Record<string, unknown>>;
  const leadIds = leads.map((row) => row.id as string);

  const assignmentAtByLead = new Map<string, string>();
  const openFollowupsByLead = new Map<string, { open: number; overdue: number }>();

  if (leadIds.length > 0) {
    const [{ data: events }, { data: followups }] = await Promise.all([
      supabase
        .from("admission_lead_assignment_events")
        .select("lead_id, performed_at, event_type")
        .eq("institution_id", institutionId)
        .in("lead_id", leadIds)
        .in("event_type", ["LEAD_ASSIGNED", "LEAD_REASSIGNED", "ASSIGNMENT_ENGINE_APPLIED"])
        .order("performed_at", { ascending: false }),
      supabase
        .from("admission_lead_followups")
        .select("lead_id, status, due_at")
        .eq("institution_id", institutionId)
        .in("lead_id", leadIds)
        .eq("status", "OPEN"),
    ]);

    for (const event of events ?? []) {
      const leadId = event.lead_id as string;
      if (!assignmentAtByLead.has(leadId)) {
        assignmentAtByLead.set(leadId, event.performed_at as string);
      }
    }
    for (const followup of followups ?? []) {
      const leadId = followup.lead_id as string;
      const current = openFollowupsByLead.get(leadId) ?? { open: 0, overdue: 0 };
      current.open += 1;
      if (followup.due_at && new Date(followup.due_at as string).getTime() < now.getTime()) {
        current.overdue += 1;
      }
      openFollowupsByLead.set(leadId, current);
    }
  }

  const rows: InactiveLeadRow[] = [];
  const counsellorTotals = new Map<string, CounsellorInactivityCount>();

  for (const row of leads) {
    const assignedToUserId = (row.assigned_to_user_id as string | null) ?? null;
    const assignee = one(row.users as { full_name: string } | { full_name: string }[] | null);
    const assignedAt = assignmentAtByLead.get(row.id as string) ?? (row.created_at as string | null);
    const lastActivityAt = (row.updated_at as string | null) ?? null;
    const nextFollowUpAt = (row.next_follow_up_at as string | null) ?? null;
    const followupStats = openFollowupsByLead.get(row.id as string) ?? { open: 0, overdue: 0 };
    const classification = classifyLead({
      assignedAt,
      lastActivityAt,
      nextFollowUpAt,
      overdueFollowups: followupStats.overdue,
      now,
      thresholdDays: days,
    });

    // Avoid false inactivity when applicant is awaiting a scheduled future follow-up.
    if (classification === "SCHEDULED_FUTURE_FOLLOW_UP") continue;
    if (classification === "RECENTLY_PROGRESSED") continue;

    const inactivityDays = daysBetween(lastActivityAt ?? assignedAt ?? now.toISOString(), now);
    const item: InactiveLeadRow = {
      id: row.id as string,
      lead_number: row.lead_number as string,
      first_name: row.first_name as string,
      middle_name: (row.middle_name as string | null) ?? null,
      last_name: row.last_name as string,
      status: row.status as string,
      assigned_to_user_id: assignedToUserId,
      assigned_to_name: assignee?.full_name ?? null,
      assigned_at: assignedAt,
      last_activity_at: lastActivityAt,
      next_follow_up_at: nextFollowUpAt,
      open_followup_count: followupStats.open,
      overdue_followup_count: followupStats.overdue,
      inactivity_days: inactivityDays,
      classification,
    };
    rows.push(item);

    if (assignedToUserId) {
      const existing = counsellorTotals.get(assignedToUserId) ?? {
        counsellorUserId: assignedToUserId,
        counsellorName: assignee?.full_name ?? "Counsellor",
        inactiveCount: 0,
      };
      existing.inactiveCount += 1;
      counsellorTotals.set(assignedToUserId, existing);
    }
  }

  return {
    rows,
    total: count ?? rows.length,
    page: query.page,
    pageSize: query.pageSize,
    days,
    byCounsellor: [...counsellorTotals.values()].sort((a, b) => b.inactiveCount - a.inactiveCount),
  };
}

export const LEAD_INACTIVITY_DAY_OPTIONS = INACTIVITY_DAY_OPTIONS;
