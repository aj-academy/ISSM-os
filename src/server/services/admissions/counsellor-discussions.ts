import "server-only";

import {
  classifyCounsellingQueueStatus,
  counsellingQueueLastActivity,
  counsellingQueueNextAction,
  COUNSELLING_UNIVERSITY_UNSET,
  type CounsellingQueueStatus,
} from "@/lib/admissions/counselling-queue";
import {
  counsellorDiscussionNotePatch,
  discussionMeetingPatch,
  discussionScheduleTransition,
} from "@/lib/admissions/discussion-notes";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionCounsellorDiscussionListQuerySchema,
  admissionCounsellorDiscussionSaveSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsApplicationsWriter,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { loadBusinessJourneySnapshots } from "@/server/services/admissions/business-journey-snapshots";
import {
  fetchPersistedDiscussionTabCounts,
  listDiscussionWorkspacePersistedPage,
  resolveDiscussionWorkspaceSearchApplicationIds,
  scanDiscussionWorkspaceCounts,
  scanDiscussionWorkspaceQueue,
  loadLeadsForApplicationIds,
  resolveCounsellorApplicationIds,
  type DiscussionWorkspaceApplicationFilters,
} from "@/server/services/admissions/discussion-workspace-list";
import type { BusinessJourneySnapshot } from "@/lib/admissions/business-journey";
import {
  admissionApplicantDisplayName,
  type AdmissionApplicationCounsellorPanel,
  type AdmissionApplicationStatus,
  type AdmissionCounsellorDiscussion,
  type AdmissionCounsellorDiscussionListItem,
} from "@/types/admissions";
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

function mapDiscussion(row: Record<string, unknown>): AdmissionCounsellorDiscussion {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    application_id: String(row.application_id),
    status: row.status as AdmissionCounsellorDiscussion["status"],
    scheduled_at: (row.scheduled_at as string | null) ?? null,
    meeting_mode: (row.meeting_mode as AdmissionCounsellorDiscussion["meeting_mode"]) ?? null,
    meeting_link: (row.meeting_link as string | null) ?? null,
    meeting_venue: (row.meeting_venue as string | null) ?? null,
    interest_level: (row.interest_level as string | null) ?? null,
    concerns: (row.concerns as string | null) ?? null,
    recommendation: (row.recommendation as string | null) ?? null,
    next_action_notes: (row.next_action_notes as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    discussed_by: (row.discussed_by as string | null) ?? null,
    discussed_at: (row.discussed_at as string | null) ?? null,
    revision: Number(row.revision ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function emitDiscussionEvent(input: {
  institutionId: string;
  eventType: "COUNSELLOR_DISCUSSION_SCHEDULED" | "COUNSELLOR_DISCUSSION_RESCHEDULED";
  discussionId: string;
  applicationId: string;
  scheduledAt: string;
  eventKey: string;
}) {
  const service = createServiceRoleClient();
  try {
    await service.rpc("admissions_emit_domain_event", {
      p_institution_id: input.institutionId,
      p_event_type: input.eventType,
      p_aggregate_type: "ADMISSION_COUNSELLOR_DISCUSSION",
      p_aggregate_id: input.discussionId,
      p_event_key: input.eventKey,
      p_payload: {
        application_id: input.applicationId,
        counsellor_discussion_id: input.discussionId,
        scheduled_at: input.scheduledAt,
      },
    });
  } catch {
    logger.warn("Counsellor discussion domain event emit skipped", { eventType: input.eventType });
  }
}

const COUNSELLING_LIST_SELECT = `
  id, application_number, status, awarding_university_id, admission_program_offering_id,
  updated_at, created_at, applicant_id,
  admission_applicants!admission_applications_applicant_id_fkey!inner (
    first_name, middle_name, last_name, email, mobile
  ),
  admission_awarding_universities (
    code, name
  ),
  admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner (
    id, programme_id, admission_intake_id,
    programmes!admission_program_offerings_programme_id_fkey!inner ( id, code, name ),
    admission_intakes!admission_program_offerings_admission_intake_id_fkey!inner (
      id, code, name
    )
  )
`;

const COUNSELLING_DISCUSSION_PAGE_SELECT = `
  id, application_id, status, scheduled_at, discussed_at, next_action_notes, updated_at, created_at,
  admission_applications!inner (
    ${COUNSELLING_LIST_SELECT.replace(/\n/g, " ").trim()}
  )
`;

function oneJoin<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function inDateRange(value: string | null, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!value || !Number.isFinite(Date.parse(value))) return false;
  const ts = Date.parse(value);
  if (from && ts < Date.parse(from)) return false;
  if (to) {
    const end = Date.parse(to);
    // Inclusive end-of-day when only a date (YYYY-MM-DD) is provided.
    const endTs = /^\d{4}-\d{2}-\d{2}$/.test(to) ? end + 24 * 60 * 60 * 1000 - 1 : end;
    if (ts > endTs) return false;
  }
  return true;
}

function sortCounsellingRows(
  rows: AdmissionCounsellorDiscussionListItem[],
  status: CounsellingQueueStatus,
): AdmissionCounsellorDiscussionListItem[] {
  const copy = [...rows];
  if (status === "SCHEDULED") {
    copy.sort((a, b) => {
      const aTs = a.scheduled_at ? Date.parse(a.scheduled_at) : Number.POSITIVE_INFINITY;
      const bTs = b.scheduled_at ? Date.parse(b.scheduled_at) : Number.POSITIVE_INFINITY;
      if (aTs !== bTs) return aTs - bTs;
      return a.application_number.localeCompare(b.application_number);
    });
    return copy;
  }
  if (status === "COMPLETED") {
    copy.sort((a, b) => {
      const aTs = a.completed_at ? Date.parse(a.completed_at) : 0;
      const bTs = b.completed_at ? Date.parse(b.completed_at) : 0;
      if (aTs !== bTs) return bTs - aTs;
      return a.application_number.localeCompare(b.application_number);
    });
    return copy;
  }
  copy.sort((a, b) => {
    const aTs = Date.parse(a.last_activity);
    const bTs = Date.parse(b.last_activity);
    if (aTs !== bTs) return bTs - aTs;
    return a.application_number.localeCompare(b.application_number);
  });
  return copy;
}

export type CounsellorDiscussionListResult = {
  rows: AdmissionCounsellorDiscussionListItem[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<CounsellingQueueStatus, number>;
};

function buildCounsellingDiscussionListItem(input: {
  applicationRow: Record<string, unknown>;
  discussion: Record<string, unknown> | null;
  snapshot: BusinessJourneySnapshot;
  counsellor: { id: string | null; name: string | null };
}): AdmissionCounsellorDiscussionListItem | null {
  const applicationId = String(input.applicationRow.id);
  const discussionStatus =
    (input.discussion?.status as AdmissionCounsellorDiscussion["status"] | undefined) ?? null;
  const queueStatus = classifyCounsellingQueueStatus(input.snapshot, discussionStatus);
  if (!queueStatus) return null;

  const applicant = oneJoin(
    input.applicationRow.admission_applicants as
      | {
          first_name: string;
          middle_name: string | null;
          last_name: string;
        }
      | {
          first_name: string;
          middle_name: string | null;
          last_name: string;
        }[]
      | null,
  );
  const offering = oneJoin(
    input.applicationRow.admission_program_offerings as
      | Record<string, unknown>
      | Record<string, unknown>[]
      | null,
  );
  const programme = oneJoin(
    offering?.programmes as
      | { id: string; code: string; name: string }
      | { id: string; code: string; name: string }[]
      | null,
  );
  const intake = oneJoin(
    offering?.admission_intakes as
      | { id: string; code: string; name: string }
      | { id: string; code: string; name: string }[]
      | null,
  );
  const university = oneJoin(
    input.applicationRow.admission_awarding_universities as
      | { code: string; name: string }
      | { code: string; name: string }[]
      | null,
  );

  const scheduledAt = (input.discussion?.scheduled_at as string | null) ?? null;
  const completedAt = (input.discussion?.discussed_at as string | null) ?? null;

  return {
    application_id: applicationId,
    application_number: String(input.applicationRow.application_number ?? ""),
    student_name: applicant ? admissionApplicantDisplayName(applicant) : "—",
    programme_id: programme?.id ?? null,
    programme_code: programme?.code ?? "",
    programme_name: programme?.name ?? "",
    intake_id: intake?.id ?? null,
    intake_code: intake?.code ?? "",
    awarding_university_id: (input.applicationRow.awarding_university_id as string | null) ?? null,
    awarding_university_name: university?.name ?? null,
    awarding_university_code: university?.code ?? null,
    assigned_counsellor_id: input.counsellor.id,
    assigned_counsellor_name: input.counsellor.name,
    discussion_id: input.discussion ? String(input.discussion.id) : null,
    discussion_status: discussionStatus,
    queue_status: queueStatus,
    scheduled_at: scheduledAt,
    completed_at: completedAt,
    last_activity: counsellingQueueLastActivity({
      discussionUpdatedAt: (input.discussion?.updated_at as string | null) ?? null,
      discussedAt: completedAt,
      scheduledAt,
      applicationUpdatedAt: String(
        input.applicationRow.updated_at ?? input.applicationRow.created_at,
      ),
    }),
    next_action: counsellingQueueNextAction(input.snapshot, queueStatus),
    next_action_notes: (input.discussion?.next_action_notes as string | null) ?? null,
  };
}

function counsellingWorkspaceApplicationFilters(
  query: {
    programmeId?: string;
    intakeId?: string;
    awardingUniversityId?: string;
  },
  searchApplicationIds: string[] | null,
): DiscussionWorkspaceApplicationFilters {
  return {
    programmeId: query.programmeId,
    intakeId: query.intakeId,
    awardingUniversityId: query.awardingUniversityId,
    universityUnset: COUNSELLING_UNIVERSITY_UNSET,
    applicationIds: searchApplicationIds,
  };
}

const counsellingScanAndCountShared = {
  pickDiscussionStatus: (discussion: Record<string, unknown> | null) =>
    (discussion?.status as string | undefined) ?? null,
  inDateRange,
  passesExtraFilters: () => true,
};

/**
 * Operational counselling workspace list.
 * AWAITING includes R3-eligible applications without a discussion row.
 * Does not create tables/RPCs; reuses journey snapshots + discussion rows.
 */
export async function listCounsellorDiscussions(
  input: unknown = {},
): Promise<CounsellorDiscussionListResult> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionCounsellorDiscussionListQuerySchema, input ?? {});
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const emptyCounts: Record<CounsellingQueueStatus, number> = {
    AWAITING: 0,
    SCHEDULED: 0,
    COMPLETED: 0,
    CANCELLED: 0,
  };

  let searchApplicationIds: string[] | null = null;
  if (query.search) {
    searchApplicationIds = await resolveDiscussionWorkspaceSearchApplicationIds(
      supabase,
      institutionId,
      query.search,
    );
    if (searchApplicationIds.length === 0) {
      return {
        rows: [],
        total: 0,
        page: query.page,
        pageSize: query.pageSize,
        counts: emptyCounts,
      };
    }
  }

  const applicationFilters = counsellingWorkspaceApplicationFilters(query, searchApplicationIds);
  const counsellorApplicationIds = query.counsellorId
    ? await resolveCounsellorApplicationIds(supabase, institutionId, query.counsellorId)
    : null;

  if (query.status !== "AWAITING") {
    const [page, persistedCounts, awaitingCounts] = await Promise.all([
      listDiscussionWorkspacePersistedPage({
        supabase,
        institutionId,
        table: "admission_counsellor_discussions",
        discussionListSelect: COUNSELLING_DISCUSSION_PAGE_SELECT,
        status: query.status,
        page: query.page,
        pageSize: query.pageSize,
        applicationFilters,
        counsellorId: query.counsellorId,
        scheduledFrom: query.scheduledFrom,
        scheduledTo: query.scheduledTo,
        completedFrom: query.completedFrom,
        completedTo: query.completedTo,
      }),
      fetchPersistedDiscussionTabCounts(
        supabase,
        institutionId,
        "admission_counsellor_discussions",
        applicationFilters,
        counsellorApplicationIds,
      ),
      scanDiscussionWorkspaceCounts<CounsellingQueueStatus>({
        supabase,
        institutionId,
        applicationListSelect: COUNSELLING_LIST_SELECT,
        discussionTable: "admission_counsellor_discussions",
        applicationFilters,
        status: "AWAITING",
        page: query.page,
        pageSize: query.pageSize,
        counsellorId: query.counsellorId,
        scheduledFrom: query.scheduledFrom,
        scheduledTo: query.scheduledTo,
        completedFrom: query.completedFrom,
        completedTo: query.completedTo,
        classifyQueueStatus: (snapshot, discussionStatus) =>
          classifyCounsellingQueueStatus(
            snapshot,
            discussionStatus as AdmissionCounsellorDiscussion["status"] | null,
          ),
        countsSeed: emptyCounts,
        ...counsellingScanAndCountShared,
      }),
    ]);

    const pageApplicationIds = page.applicationRows.map((row) => String(row.id));
    const discussionByApp = new Map<string, Record<string, unknown>>();
    for (const row of page.discussionRows) {
      discussionByApp.set(String(row.application_id), row);
    }

    const [snapshots, leadsByApp] = await Promise.all([
      loadBusinessJourneySnapshots({
        institutionId,
        applications: page.applicationRows.map((row) => ({
          id: String(row.id),
          status: row.status as AdmissionApplicationStatus,
          offeringId: (row.admission_program_offering_id as string | null) ?? null,
        })),
      }),
      loadLeadsForApplicationIds(supabase, institutionId, pageApplicationIds),
    ]);

    const rows: AdmissionCounsellorDiscussionListItem[] = [];
    for (const applicationRow of page.applicationRows) {
      const applicationId = String(applicationRow.id);
      const discussion = discussionByApp.get(applicationId) ?? null;
      const snapshot = snapshots.get(applicationId);
      if (!snapshot) continue;
      const item = buildCounsellingDiscussionListItem({
        applicationRow,
        discussion,
        snapshot,
        counsellor: leadsByApp.get(applicationId) ?? { id: null, name: null },
      });
      if (item && item.queue_status === query.status) {
        rows.push(item);
      }
    }

    const counts: Record<CounsellingQueueStatus, number> = {
      ...awaitingCounts,
      ...persistedCounts,
      [query.status]: page.total,
    };

    return {
      rows,
      total: page.total,
      page: query.page,
      pageSize: query.pageSize,
      counts,
    };
  }

  const scanned = await scanDiscussionWorkspaceQueue<
    CounsellingQueueStatus,
    AdmissionCounsellorDiscussionListItem
  >({
    supabase,
    institutionId,
    applicationListSelect: COUNSELLING_LIST_SELECT,
    discussionTable: "admission_counsellor_discussions",
    applicationFilters,
    status: query.status,
    page: query.page,
    pageSize: query.pageSize,
    counsellorId: query.counsellorId,
    scheduledFrom: query.scheduledFrom,
    scheduledTo: query.scheduledTo,
    completedFrom: query.completedFrom,
    completedTo: query.completedTo,
    classifyQueueStatus: (snapshot, discussionStatus) =>
      classifyCounsellingQueueStatus(
        snapshot,
        discussionStatus as AdmissionCounsellorDiscussion["status"] | null,
      ),
    buildListItem: buildCounsellingDiscussionListItem,
    sortRows: sortCounsellingRows,
    countsSeed: emptyCounts,
    ...counsellingScanAndCountShared,
  });

  return {
    rows: scanned.rows,
    total: scanned.total,
    page: query.page,
    pageSize: query.pageSize,
    counts: scanned.counts,
  };
}

export async function getApplicationCounsellorPanel(
  applicationId: string,
): Promise<AdmissionApplicationCounsellorPanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_counsellor_discussions")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("application_id", applicationId)
    .maybeSingle();
  if (error) {
    logger.error("Counsellor discussion load failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return { discussion: data ? mapDiscussion(data as Record<string, unknown>) : null };
}

export async function saveCounsellorDiscussion(
  input: unknown,
  institutionId: string,
): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  if (ctx.session.user.institution_id !== institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const payload = parseOrThrow(admissionCounsellorDiscussionSaveSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const userId = ctx.session.user.id;

  const { data: application } = await supabase
    .from("admission_applications")
    .select("id")
    .eq("id", payload.applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const { data: existing, error: existingError } = await supabase
    .from("admission_counsellor_discussions")
    .select("id, revision, status, scheduled_at")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (existingError) throw new AppError("INTERNAL_ERROR");

  if (existing?.status === "COMPLETED" && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Counsellor discussion is already completed.");
  }
  if (existing?.status === "CANCELLED" && !payload.scheduledAt?.trim() && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Cancelled counsellor discussion cannot be edited.");
  }

  const scheduleProvided = payload.scheduledAt !== undefined;
  const scheduledAtRaw = scheduleProvided ? payload.scheduledAt?.trim() || null : null;
  const providedScheduledAt =
    scheduledAtRaw && Number.isFinite(Date.parse(scheduledAtRaw))
      ? new Date(scheduledAtRaw).toISOString()
      : null;
  const transition = discussionScheduleTransition({
    existingStatus: (existing?.status as AdmissionCounsellorDiscussion["status"] | undefined) ?? null,
    existingScheduledAt: (existing?.scheduled_at as string | null) ?? null,
    scheduledAtProvided: scheduleProvided,
    scheduledAt: providedScheduledAt,
    complete: payload.complete,
    cancel: payload.cancel,
  });
  const nextStatus = transition.status;
  const scheduledAt = transition.scheduledAt;

  const base = {
    ...counsellorDiscussionNotePatch({
      interestLevel: payload.interestLevel,
      concerns: payload.concerns,
      recommendation: payload.recommendation,
      nextActionNotes: payload.nextActionNotes,
      remarks: payload.remarks,
    }),
    ...discussionMeetingPatch({
      meetingMode: payload.meetingMode,
      meetingLink: payload.meetingLink,
      meetingVenue: payload.meetingVenue,
    }),
    updated_by: userId,
  };

  const schedulePatch: {
    status: AdmissionCounsellorDiscussion["status"];
    scheduled_at: string | null;
    discussed_by?: string;
    discussed_at?: string;
  } =
    nextStatus === "COMPLETED"
      ? {
          status: "COMPLETED",
          scheduled_at: scheduledAt,
          discussed_by: userId,
          discussed_at: new Date().toISOString(),
        }
      : { status: nextStatus, scheduled_at: scheduledAt };

  if (existing) {
    const previousScheduledAt = (existing.scheduled_at as string | null) ?? null;
    const patch = {
      ...base,
      ...schedulePatch,
      revision: Number(existing.revision ?? 1) + 1,
    };
    const { data, error } = await supabase
      .from("admission_counsellor_discussions")
      .update(patch)
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .select("id, scheduled_at, status")
      .single();
    if (error) {
      logger.error("Counsellor discussion update failed", { code: error.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }

    if (nextStatus === "SCHEDULED" && scheduledAt) {
      const rescheduled =
        previousScheduledAt != null &&
        Date.parse(previousScheduledAt) !== Date.parse(scheduledAt);
      await emitDiscussionEvent({
        institutionId,
        eventType: rescheduled
          ? "COUNSELLOR_DISCUSSION_RESCHEDULED"
          : "COUNSELLOR_DISCUSSION_SCHEDULED",
        discussionId: data.id as string,
        applicationId: payload.applicationId,
        scheduledAt,
        eventKey: rescheduled
          ? `COUNSELLOR_DISCUSSION_RESCHEDULED:${data.id}:${scheduledAt}`
          : `COUNSELLOR_DISCUSSION_SCHEDULED:${data.id}:${scheduledAt}`,
      });
    }

    await writeAuditLog({
      institutionId,
      actorUserId: userId,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "COUNSELLOR_DISCUSSION_SAVED",
      entityType: "ADMISSION_APPLICATION",
      entityId: payload.applicationId,
      after: { discussion_id: data.id, status: nextStatus, scheduled_at: scheduledAt },
    });
    return { id: data.id as string };
  }

  const insert = {
    institution_id: institutionId,
    application_id: payload.applicationId,
    ...base,
    ...schedulePatch,
    created_by: userId,
  };
  const { data, error } = await supabase
    .from("admission_counsellor_discussions")
    .insert(insert)
    .select("id, scheduled_at, status")
    .single();
  if (error) {
    logger.error("Counsellor discussion insert failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  if (nextStatus === "SCHEDULED" && scheduledAt) {
    await emitDiscussionEvent({
      institutionId,
      eventType: "COUNSELLOR_DISCUSSION_SCHEDULED",
      discussionId: data.id as string,
      applicationId: payload.applicationId,
      scheduledAt,
      eventKey: `COUNSELLOR_DISCUSSION_SCHEDULED:${data.id}:${scheduledAt}`,
    });
  }

  await writeAuditLog({
    institutionId,
    actorUserId: userId,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "COUNSELLOR_DISCUSSION_SAVED",
    entityType: "ADMISSION_APPLICATION",
    entityId: payload.applicationId,
    after: { discussion_id: data.id, status: nextStatus, scheduled_at: scheduledAt },
  });
  return { id: data.id as string };
}
