import "server-only";

import {
  classifyFeeDiscussionQueueStatus,
  feeDiscussionQueueLastActivity,
  feeDiscussionQueueNextAction,
  FEE_DISCUSSION_UNIVERSITY_UNSET,
  type FeeDiscussionQueueStatus,
} from "@/lib/admissions/fee-discussion-queue";
import {
  discussionMeetingPatch,
  discussionScheduleTransition,
  feeDiscussionNotePatch,
} from "@/lib/admissions/discussion-notes";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { BusinessJourneySnapshot } from "@/lib/admissions/business-journey";
import {
  admissionFeeDiscussionListQuerySchema,
  admissionFeeDiscussionSaveSchema,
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
import {
  admissionApplicantDisplayName,
  type AdmissionApplicationFeePanel,
  type AdmissionApplicationStatus,
  type AdmissionFeeDiscussion,
  type AdmissionFeeDiscussionListItem,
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

function mapDiscussion(row: Record<string, unknown>): AdmissionFeeDiscussion {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    application_id: String(row.application_id),
    status: row.status as AdmissionFeeDiscussion["status"],
    scheduled_at: (row.scheduled_at as string | null) ?? null,
    meeting_mode: (row.meeting_mode as AdmissionFeeDiscussion["meeting_mode"]) ?? null,
    meeting_link: (row.meeting_link as string | null) ?? null,
    meeting_venue: (row.meeting_venue as string | null) ?? null,
    proposed_amount:
      row.proposed_amount == null || row.proposed_amount === ""
        ? null
        : Number(row.proposed_amount),
    agreed_amount:
      row.agreed_amount == null || row.agreed_amount === "" ? null : Number(row.agreed_amount),
    currency_code: String(row.currency_code ?? "INR"),
    scholarship_notes: (row.scholarship_notes as string | null) ?? null,
    payment_plan_notes: (row.payment_plan_notes as string | null) ?? null,
    interest_level: (row.interest_level as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    discussed_by: (row.discussed_by as string | null) ?? null,
    discussed_at: (row.discussed_at as string | null) ?? null,
    revision: Number(row.revision ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function emitFeeDiscussionEvent(input: {
  institutionId: string;
  eventType: "FEE_DISCUSSION_SCHEDULED" | "FEE_DISCUSSION_RESCHEDULED";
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
      p_aggregate_type: "ADMISSION_FEE_DISCUSSION",
      p_aggregate_id: input.discussionId,
      p_event_key: input.eventKey,
      p_payload: {
        application_id: input.applicationId,
        fee_discussion_id: input.discussionId,
        scheduled_at: input.scheduledAt,
      },
    });
  } catch {
    logger.warn("Fee discussion domain event emit skipped", { eventType: input.eventType });
  }
}

const FEE_DISCUSSION_LIST_SELECT = `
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

const FEE_DISCUSSION_PAGE_SELECT = `
  id, application_id, status, scheduled_at, discussed_at, updated_at, created_at,
  admission_applications!inner (
    ${FEE_DISCUSSION_LIST_SELECT.replace(/\n/g, " ").trim()}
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

function sortFeeDiscussionRows(
  rows: AdmissionFeeDiscussionListItem[],
  status: FeeDiscussionQueueStatus,
): AdmissionFeeDiscussionListItem[] {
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

export type FeeDiscussionListResult = {
  rows: AdmissionFeeDiscussionListItem[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<FeeDiscussionQueueStatus, number>;
};

function buildFeeDiscussionListItem(input: {
  applicationRow: Record<string, unknown>;
  discussion: Record<string, unknown> | null;
  snapshot: BusinessJourneySnapshot;
  counsellor: { id: string | null; name: string | null };
}): AdmissionFeeDiscussionListItem | null {
  const applicationId = String(input.applicationRow.id);
  const discussionStatus =
    (input.discussion?.status as AdmissionFeeDiscussion["status"] | undefined) ?? null;
  const queueStatus = classifyFeeDiscussionQueueStatus(input.snapshot, discussionStatus);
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
    last_activity: feeDiscussionQueueLastActivity({
      discussionUpdatedAt: (input.discussion?.updated_at as string | null) ?? null,
      discussedAt: completedAt,
      scheduledAt,
      applicationUpdatedAt: String(
        input.applicationRow.updated_at ?? input.applicationRow.created_at,
      ),
    }),
    next_action: feeDiscussionQueueNextAction(input.snapshot, queueStatus),
  };
}

function feeWorkspaceApplicationFilters(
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
    universityUnset: FEE_DISCUSSION_UNIVERSITY_UNSET,
    applicationIds: searchApplicationIds,
  };
}

const feeScanAndCountShared = {
  pickDiscussionStatus: (discussion: Record<string, unknown> | null) =>
    (discussion?.status as string | undefined) ?? null,
  inDateRange,
  passesExtraFilters: () => true,
};

/**
 * Operational fee-discussion workspace list (Round 4).
 * AWAITING includes R4-eligible applications without a discussion row.
 * List projection excludes amounts and sensitive note fields.
 * Does not create tables/RPCs; reuses journey snapshots + discussion rows.
 */
export async function listFeeDiscussions(
  input: unknown = {},
): Promise<FeeDiscussionListResult> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionFeeDiscussionListQuerySchema, input ?? {});
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const emptyCounts: Record<FeeDiscussionQueueStatus, number> = {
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

  const applicationFilters = feeWorkspaceApplicationFilters(query, searchApplicationIds);
  const counsellorApplicationIds = query.counsellorId
    ? await resolveCounsellorApplicationIds(supabase, institutionId, query.counsellorId)
    : null;

  if (query.status !== "AWAITING") {
    const [page, persistedCounts, awaitingCounts] = await Promise.all([
      listDiscussionWorkspacePersistedPage({
        supabase,
        institutionId,
        table: "admission_fee_discussions",
        discussionListSelect: FEE_DISCUSSION_PAGE_SELECT,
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
        "admission_fee_discussions",
        applicationFilters,
        counsellorApplicationIds,
      ),
      scanDiscussionWorkspaceCounts<FeeDiscussionQueueStatus>({
        supabase,
        institutionId,
        applicationListSelect: FEE_DISCUSSION_LIST_SELECT,
        discussionTable: "admission_fee_discussions",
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
          classifyFeeDiscussionQueueStatus(
            snapshot,
            discussionStatus as AdmissionFeeDiscussion["status"] | null,
          ),
        countsSeed: emptyCounts,
        ...feeScanAndCountShared,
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

    const rows: AdmissionFeeDiscussionListItem[] = [];
    for (const applicationRow of page.applicationRows) {
      const applicationId = String(applicationRow.id);
      const discussion = discussionByApp.get(applicationId) ?? null;
      const snapshot = snapshots.get(applicationId);
      if (!snapshot) continue;
      const item = buildFeeDiscussionListItem({
        applicationRow,
        discussion,
        snapshot,
        counsellor: leadsByApp.get(applicationId) ?? { id: null, name: null },
      });
      if (item && item.queue_status === query.status) {
        rows.push(item);
      }
    }

    const counts: Record<FeeDiscussionQueueStatus, number> = {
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
    FeeDiscussionQueueStatus,
    AdmissionFeeDiscussionListItem
  >({
    supabase,
    institutionId,
    applicationListSelect: FEE_DISCUSSION_LIST_SELECT,
    discussionTable: "admission_fee_discussions",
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
      classifyFeeDiscussionQueueStatus(
        snapshot,
        discussionStatus as AdmissionFeeDiscussion["status"] | null,
      ),
    buildListItem: buildFeeDiscussionListItem,
    sortRows: sortFeeDiscussionRows,
    countsSeed: emptyCounts,
    ...feeScanAndCountShared,
  });

  return {
    rows: scanned.rows,
    total: scanned.total,
    page: query.page,
    pageSize: query.pageSize,
    counts: scanned.counts,
  };
}

export async function getApplicationFeePanel(
  applicationId: string,
): Promise<AdmissionApplicationFeePanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_fee_discussions")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("application_id", applicationId)
    .maybeSingle();
  if (error) {
    logger.error("Fee discussion load failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return { discussion: data ? mapDiscussion(data as Record<string, unknown>) : null };
}

export async function saveFeeDiscussion(
  input: unknown,
  institutionId: string,
): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  if (ctx.session.user.institution_id !== institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const payload = parseOrThrow(admissionFeeDiscussionSaveSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const userId = ctx.session.user.id;

  const { data: selection, error: selectionError } = await supabase
    .from("admission_selection_decisions")
    .select("decision")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (selectionError) throw new AppError("INTERNAL_ERROR");
  if (selection?.decision !== "SELECTED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Fee discussion requires a SELECTED selection decision.",
    );
  }

  const { data: existing, error: existingError } = await supabase
    .from("admission_fee_discussions")
    .select("id, revision, status, scheduled_at")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (existingError) throw new AppError("INTERNAL_ERROR");

  if (existing?.status === "COMPLETED" && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Fee discussion is already completed.");
  }
  if (existing?.status === "CANCELLED" && !payload.scheduledAt?.trim() && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Cancelled fee discussion cannot be edited.");
  }

  const scheduleProvided = payload.scheduledAt !== undefined;
  const scheduledAtRaw = scheduleProvided ? payload.scheduledAt?.trim() || null : null;
  const providedScheduledAt =
    scheduledAtRaw && Number.isFinite(Date.parse(scheduledAtRaw))
      ? new Date(scheduledAtRaw).toISOString()
      : null;
  const transition = discussionScheduleTransition({
    existingStatus: (existing?.status as AdmissionFeeDiscussion["status"] | undefined) ?? null,
    existingScheduledAt: (existing?.scheduled_at as string | null) ?? null,
    scheduledAtProvided: scheduleProvided,
    scheduledAt: providedScheduledAt,
    complete: payload.complete,
    cancel: payload.cancel,
  });
  const nextStatus = transition.status;
  const scheduledAt = transition.scheduledAt;

  const base = {
    proposed_amount: payload.proposedAmount ?? null,
    agreed_amount: payload.agreedAmount ?? null,
    currency_code: (payload.currencyCode ?? "INR").toUpperCase(),
    scholarship_notes: payload.scholarshipNotes?.trim() || null,
    payment_plan_notes: payload.paymentPlanNotes?.trim() || null,
    ...feeDiscussionNotePatch({
      interestLevel: payload.interestLevel,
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
    status: AdmissionFeeDiscussion["status"];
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
      .from("admission_fee_discussions")
      .update(patch)
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .select("id, scheduled_at, status")
      .single();
    if (error) {
      logger.error("Fee discussion update failed", { code: error.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }

    if (nextStatus === "SCHEDULED" && scheduledAt) {
      const rescheduled =
        previousScheduledAt != null &&
        Date.parse(previousScheduledAt) !== Date.parse(scheduledAt);
      await emitFeeDiscussionEvent({
        institutionId,
        eventType: rescheduled ? "FEE_DISCUSSION_RESCHEDULED" : "FEE_DISCUSSION_SCHEDULED",
        discussionId: data.id as string,
        applicationId: payload.applicationId,
        scheduledAt,
        eventKey: rescheduled
          ? `FEE_DISCUSSION_RESCHEDULED:${data.id}:${scheduledAt}`
          : `FEE_DISCUSSION_SCHEDULED:${data.id}:${scheduledAt}`,
      });
    }

    await writeAuditLog({
      institutionId,
      actorUserId: userId,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "FEE_DISCUSSION_SAVED",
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
    .from("admission_fee_discussions")
    .insert(insert)
    .select("id, scheduled_at, status")
    .single();
  if (error) {
    logger.error("Fee discussion insert failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  if (nextStatus === "SCHEDULED" && scheduledAt) {
    await emitFeeDiscussionEvent({
      institutionId,
      eventType: "FEE_DISCUSSION_SCHEDULED",
      discussionId: data.id as string,
      applicationId: payload.applicationId,
      scheduledAt,
      eventKey: `FEE_DISCUSSION_SCHEDULED:${data.id}:${scheduledAt}`,
    });
  }

  await writeAuditLog({
    institutionId,
    actorUserId: userId,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "FEE_DISCUSSION_SAVED",
    entityType: "ADMISSION_APPLICATION",
    entityId: payload.applicationId,
    after: { discussion_id: data.id, status: nextStatus, scheduled_at: scheduledAt },
  });
  return { id: data.id as string };
}
