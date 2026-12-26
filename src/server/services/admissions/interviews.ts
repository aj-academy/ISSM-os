import "server-only";

import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import { chunkIds, APPLICATION_SEARCH_ID_CHUNK } from "@/lib/admissions/application-search";
import {
  INTERVIEW_LIST_BATCH_SIZE,
  INTERVIEW_LIST_PAGE_SIZE,
  mergeInterviewsBySchedule,
} from "@/lib/admissions/interview-list";
import { normalizeOperationalQueueUniversityId } from "@/lib/admissions/operational-queue";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  assertInterviewMeetingLink,
  meetingLinkForReschedule,
  resolveInterviewScheduleInstant,
} from "@/lib/admissions/interview-schedule";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import {
  admissionInterviewCancelSchema,
  admissionInterviewFinalizeSchema,
  admissionInterviewIdSchema,
  admissionInterviewRescheduleSchema,
  admissionInterviewScheduleSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsInterviewManager,
  requireAdmissionsInterviewScheduler,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { listInterviewRoundsForOffering } from "@/server/services/admissions/interview-config";
import {
  isEligibilityGateOpenForInterview,
  type AdmissionApplicationInterviewPanel,
  type AdmissionEligibilityReviewStatus,
  type AdmissionInterview,
  type AdmissionInterviewFinalRecommendation,
  type AdmissionInterviewPanelAssignment,
  type AdmissionInterviewReadiness,
  type AdmissionInterviewEvaluation,
  type AdmissionInterviewEvent,
  type AdmissionInterviewCriterion,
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

function mapWriteError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Interview was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions interview mutation failed", { code: error?.code ?? "UNKNOWN" });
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
    entityType: "ADMISSION_INTERVIEW",
    entityId,
    before,
    after,
  });
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function applicantDisplayName(applicant: {
  first_name?: string;
  middle_name?: string | null;
  last_name?: string;
} | null) {
  if (!applicant) return "";
  return [applicant.first_name, applicant.middle_name, applicant.last_name]
    .filter((part) => !!part && String(part).trim().length > 0)
    .join(" ");
}

type InterviewJoinRow = AdmissionInterview & {
  admission_interview_rounds?:
    | { code: string; name: string; interview_type: string }
    | { code: string; name: string; interview_type: string }[]
    | null;
  admission_applications?:
    | {
        application_number: string;
        admission_applicants?:
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null;
      }
    | {
        application_number: string;
        admission_applicants?:
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null;
      }[]
    | null;
};

function mapInterviewRow(row: InterviewJoinRow): AdmissionInterview {
  const round = one(row.admission_interview_rounds);
  const application = one(row.admission_applications);
  const applicant = one(application?.admission_applicants);
  const {
    admission_interview_rounds: _r,
    admission_applications: _a,
    ...rest
  } = row;
  return {
    ...(rest as AdmissionInterview),
    round_code: round?.code,
    round_name: round?.name,
    interview_type: round?.interview_type as AdmissionInterview["interview_type"],
    application_number: application?.application_number,
    applicant_name: applicantDisplayName(applicant),
  };
}

const INTERVIEW_LIST_SELECT = `
  id,
  institution_id,
  application_id,
  interview_round_id,
  attempt_number,
  scheduled_at,
  duration_minutes,
  mode,
  venue,
  meeting_link,
  status,
  started_at,
  completed_at,
  final_score,
  final_recommendation,
  remarks,
  finalized_by,
  finalized_at,
  created_at,
  updated_at,
  created_by,
  updated_by,
  admission_interview_rounds!admission_interviews_interview_round_id_fkey!inner (code, name, interview_type),
  admission_applications!admission_interviews_application_id_fkey!inner (
    application_number,
    awarding_university_id,
    admission_applicants!admission_applications_applicant_id_fkey!inner (first_name, middle_name, last_name)
  )
`;

async function areRequiredAssessmentsPassed(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  applicationId: string,
  offeringId: string,
): Promise<boolean> {
  const { data: mappings, error } = await supabase
    .from("admission_program_assessments")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", offeringId)
    .eq("status", "ACTIVE")
    .eq("requirement_level", "REQUIRED");
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!mappings?.length) return true;

  const results = await Promise.all(
    mappings.map(async (mapping) => {
      const { data: latest, error: attemptError } = await supabase
        .from("admission_assessment_attempts")
        .select("result")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .eq("program_assessment_id", mapping.id)
        .eq("attempt_status", "COMPLETED")
        .order("attempt_number", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (attemptError) throw new AppError("INTERNAL_ERROR");
      return latest?.result === "PASS";
    }),
  );
  return results.every(Boolean);
}

async function writeInterviewEvent(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    interviewId: string;
    eventType: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    reason?: string | null;
    remarks?: string | null;
    performedBy: string;
  },
) {
  const { error } = await supabase.from("admission_interview_events").insert({
    institution_id: input.institutionId,
    interview_id: input.interviewId,
    event_type: input.eventType,
    from_status: input.fromStatus ?? null,
    to_status: input.toStatus ?? null,
    reason: input.reason ?? null,
    remarks: input.remarks ?? null,
    performed_by: input.performedBy,
  });
  if (error) {
    logger.error("Admissions interview event insert failed", { code: error.code });
  }
}

export async function getApplicationInterviewPanel(
  applicationId: string,
): Promise<AdmissionApplicationInterviewPanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: application } = await supabase
    .from("admission_applications")
    .select("id, admission_program_offering_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const [{ data: review }, rounds, { data: interviews }, assessmentReady] = await Promise.all([
    supabase
      .from("admission_eligibility_reviews")
      .select("status")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    listInterviewRoundsForOffering(application.admission_program_offering_id),
    supabase
      .from("admission_interviews")
      .select(INTERVIEW_LIST_SELECT)
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .order("scheduled_at", { ascending: false }),
    areRequiredAssessmentsPassed(
      supabase,
      institutionId,
      applicationId,
      application.admission_program_offering_id,
    ),
  ]);

  const eligibilityStatus =
    (review?.status as AdmissionEligibilityReviewStatus | undefined) ?? null;
  const canSchedule =
    isEligibilityGateOpenForInterview(eligibilityStatus) && assessmentReady;

  return {
    rounds: rounds.filter((row) => row.status === "ACTIVE"),
    interviews: (interviews ?? []).map((row) => mapInterviewRow(row as InterviewJoinRow)),
    eligibilityStatus,
    assessmentReady,
    canSchedule,
  };
}

export type ListInterviewsResult = {
  rows: AdmissionInterview[];
  total: number;
  page: number;
  pageSize: number;
};

export async function listInterviews(
  input: {
    mineOnly?: boolean;
    upcomingOnly?: boolean;
    awardingUniversityId?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<ListInterviewsResult> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const awardingUniversityId = normalizeOperationalQueueUniversityId(input.awardingUniversityId);
  const pageSize = Math.min(
    Math.max(1, Number(input.pageSize) || INTERVIEW_LIST_PAGE_SIZE),
    INTERVIEW_LIST_PAGE_SIZE,
  );
  const page = Math.max(1, Number(input.page) || 1);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  function applyUniversity(request: any): any {
    if (awardingUniversityId === "NONE") {
      return request.is("admission_applications.awarding_university_id", null);
    }
    if (awardingUniversityId) {
      return request.eq("admission_applications.awarding_university_id", awardingUniversityId);
    }
    return request;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  function applyUpcoming(request: any): any {
    if (!input.upcomingOnly) return request;
    return request.in("status", ["SCHEDULED", "IN_PROGRESS"]);
  }

  async function fetchInterviewPage(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
    applyExtra: (request: any) => any,
  ): Promise<ListInterviewsResult> {
    const countQuery = applyUpcoming(
      applyExtra(
        applyUniversity(
          supabase
            .from("admission_interviews")
            .select("id", { count: "exact", head: true })
            .eq("institution_id", institutionId),
        ),
      ),
    );
    const dataQuery = applyUpcoming(
      applyExtra(
        applyUniversity(
          supabase
            .from("admission_interviews")
            .select(INTERVIEW_LIST_SELECT)
            .eq("institution_id", institutionId)
            .order("scheduled_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        ),
      ),
    );
    const [{ count, error: countError }, { data, error }] = await Promise.all([
      countQuery,
      dataQuery,
    ]);
    if (countError || error) {
      logger.error("Admissions interview list failed", {
        code: (countError ?? error)?.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }
    const mapped = ((data ?? []) as InterviewJoinRow[]).map((row) => mapInterviewRow(row));
    const withNames = await attachInterviewerNames(supabase, institutionId, mapped);
    return {
      rows: withNames,
      total: count ?? 0,
      page,
      pageSize,
    };
  }

  if (input.mineOnly) {
    const { count, error: countError } = await supabase
      .from("admission_interview_panel_assignments")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("user_id", ctx.session.user.id)
      .eq("status", "ACTIVE");
    if (countError) throw new AppError("INTERNAL_ERROR");
    let assignments: Array<{ id: string; interview_id: string }> = [];
    try {
      assignments = await collectBoundedPages(
        async (rangeFrom, rangeTo) => {
          const { data, error } = await supabase
            .from("admission_interview_panel_assignments")
            .select("id, interview_id")
            .eq("institution_id", institutionId)
            .eq("user_id", ctx.session.user.id)
            .eq("status", "ACTIVE")
            .order("id", { ascending: true })
            .range(rangeFrom, rangeTo);
          if (error) {
            return {
              rows: [],
              error: {
                code: error.code,
                message: error.message,
                details: error.details,
                hint: error.hint,
              },
            };
          }
          return { rows: (data ?? []) as Array<{ id: string; interview_id: string }> };
        },
        {
          pageSize: INTERVIEW_LIST_BATCH_SIZE,
          expectedTotal: typeof count === "number" ? count : null,
        },
      );
    } catch (error) {
      if (error instanceof BoundedPageFetchError) {
        logger.error("Admissions interview panel fetch failed", {
          message: error.message,
          code: error.causeError?.code ?? error.code,
        });
        throw new AppError("INTERNAL_ERROR");
      }
      throw error;
    }
    const interviewIds = [...new Set(assignments.map((row) => row.interview_id))];
    if (interviewIds.length === 0) {
      return { rows: [], total: 0, page, pageSize };
    }
    // Resolve schedule order with stub pages, then hydrate only the visible page.
    const stubs: Array<{ id: string; scheduled_at: string }> = [];
    for (const ids of chunkIds(interviewIds, APPLICATION_SEARCH_ID_CHUNK)) {
      const stubQuery = applyUpcoming(
        applyUniversity(
          supabase
            .from("admission_interviews")
            .select("id, scheduled_at")
            .eq("institution_id", institutionId)
            .in("id", ids)
            .order("scheduled_at", { ascending: false })
            .order("id", { ascending: false }),
        ),
      );
      const { data, error } = await stubQuery;
      if (error) throw new AppError("INTERNAL_ERROR");
      stubs.push(...((data ?? []) as Array<{ id: string; scheduled_at: string }>));
    }
    const ordered = mergeInterviewsBySchedule(stubs);
    const pageIds = ordered.slice(from, from + pageSize).map((row) => row.id);
    if (pageIds.length === 0) {
      return { rows: [], total: ordered.length, page, pageSize };
    }
    const { data, error } = await applyUniversity(
      supabase
        .from("admission_interviews")
        .select(INTERVIEW_LIST_SELECT)
        .eq("institution_id", institutionId)
        .in("id", pageIds),
    );
    if (error) throw new AppError("INTERNAL_ERROR");
    const byId = new Map(
      ((data ?? []) as InterviewJoinRow[]).map((row) => [row.id as string, mapInterviewRow(row)]),
    );
    const mapped = pageIds
      .map((id) => byId.get(id))
      .filter((row): row is AdmissionInterview => Boolean(row));
    const withNames = await attachInterviewerNames(supabase, institutionId, mapped);
    return { rows: withNames, total: ordered.length, page, pageSize };
  }

  return fetchInterviewPage((request) => request);
}

async function attachInterviewerNames(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  interviews: AdmissionInterview[],
): Promise<AdmissionInterview[]> {
  if (interviews.length === 0) return interviews;
  const namesByInterview = new Map<string, string[]>();
  for (const ids of chunkIds(
    interviews.map((row) => row.id),
    APPLICATION_SEARCH_ID_CHUNK,
  )) {
    const { data, error } = await supabase
      .from("admission_interview_panel_assignments")
      .select(
        `interview_id, status, users!admission_interview_panel_assignments_user_id_fkey (full_name)`,
      )
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("interview_id", ids);
    if (error) {
      logger.error("Admissions interview panel name hydrate failed", {
        code: error.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of data ?? []) {
      const interviewId = row.interview_id as string;
      const user = one(
        row.users as { full_name?: string | null } | { full_name?: string | null }[] | null,
      );
      const name = user?.full_name?.trim();
      if (!name) continue;
      const list = namesByInterview.get(interviewId) ?? [];
      if (!list.includes(name)) list.push(name);
      namesByInterview.set(interviewId, list);
    }
  }
  return interviews.map((interview) => ({
    ...interview,
    interviewer_names: namesByInterview.get(interview.id) ?? [],
  }));
}

export type AdmissionInterviewDetail = {
  interview: AdmissionInterview;
  panel: AdmissionInterviewPanelAssignment[];
  evaluations: AdmissionInterviewEvaluation[];
  criteria: AdmissionInterviewCriterion[];
  events: AdmissionInterviewEvent[];
};

export async function getInterview(interviewId: string): Promise<AdmissionInterviewDetail> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: interviewRow, error } = await supabase
    .from("admission_interviews")
    .select(INTERVIEW_LIST_SELECT)
    .eq("id", interviewId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!interviewRow) throw new AppError("NOT_FOUND", "Interview was not found.");

  const interview = mapInterviewRow(interviewRow as InterviewJoinRow);

  const [{ data: panel }, { data: evaluations }, { data: criteria }, { data: events }] =
    await Promise.all([
      supabase
        .from("admission_interview_panel_assignments")
        .select(
          `*, users!admission_interview_panel_assignments_user_id_fkey (full_name), admissions_staff_memberships!admission_interview_panel_assignments_staff_membership_id_fkey (role_code)`,
        )
        .eq("institution_id", institutionId)
        .eq("interview_id", interviewId)
        .order("assigned_at"),
      supabase
        .from("admission_interview_evaluations")
        .select(
          `*, users!admission_interview_evaluations_evaluator_user_id_fkey (full_name)`,
        )
        .eq("institution_id", institutionId)
        .eq("interview_id", interviewId)
        .order("created_at"),
      supabase
        .from("admission_interview_criteria")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("interview_round_id", interview.interview_round_id)
        .eq("status", "ACTIVE")
        .order("display_order"),
      supabase
        .from("admission_interview_events")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("interview_id", interviewId)
        .order("performed_at", { ascending: false }),
    ]);

  return {
    interview,
    panel: (panel ?? []).map((row) => {
      const user = one(
        row.users as { full_name: string } | { full_name: string }[] | null,
      );
      const membership = one(
        row.admissions_staff_memberships as
          | { role_code: string }
          | { role_code: string }[]
          | null,
      );
      const {
        users: _u,
        admissions_staff_memberships: _m,
        ...rest
      } = row as Record<string, unknown>;
      return {
        ...(rest as AdmissionInterviewPanelAssignment),
        user_name: user?.full_name ?? null,
        role_code: membership?.role_code ?? null,
      };
    }),
    evaluations: (evaluations ?? []).map((row) => {
      const user = one(
        (row as Record<string, unknown>).users as
          | { full_name: string }
          | { full_name: string }[]
          | null,
      );
      const { users: _u, ...rest } = row as Record<string, unknown>;
      return {
        ...(rest as AdmissionInterviewEvaluation),
        evaluator_name: user?.full_name ?? null,
      };
    }),
    criteria: (criteria ?? []) as AdmissionInterviewCriterion[],
    events: (events ?? []) as AdmissionInterviewEvent[],
  };
}

export async function scheduleInterview(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewScheduleSchema, {
    applicationId: raw.applicationId,
    interviewRoundId: raw.interviewRoundId,
    scheduledAt: raw.scheduledAt,
    mode: raw.mode,
    venue: raw.venue,
    meetingLink: raw.meetingLink,
    durationMinutes: raw.durationMinutes,
    panelUserIds: raw.panelUserIds,
  });
  const timeZone = await getInstitutionTimezone(ctx.session.user.institution_id);
  const scheduledAt = resolveInterviewScheduleInstant(data.scheduledAt, timeZone);
  const meetingLink = assertInterviewMeetingLink(data.meetingLink);
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("schedule_admission_interview", {
    p_application_id: data.applicationId,
    p_interview_round_id: data.interviewRoundId,
    p_scheduled_at: scheduledAt,
    p_mode: data.mode,
    p_venue: data.venue ?? null,
    p_meeting_link: meetingLink,
    p_duration_minutes: data.durationMinutes ?? null,
    p_panel_user_ids: data.panelUserIds,
  });
  if (error) mapWriteError(error);
  const interview = (Array.isArray(row) ? row[0] : row) as AdmissionInterview;
  void import("@/server/services/notifications/admissions-events").then(
    ({ flushNotificationsForAggregateBestEffort }) =>
      flushNotificationsForAggregateBestEffort(ctx.session.user.institution_id, interview.id),
  );
  return interview;
}

export async function rescheduleInterview(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewRescheduleSchema, {
    id: raw.id,
    scheduledAt: raw.scheduledAt,
    mode: raw.mode,
    venue: raw.venue,
    meetingLink: raw.meetingLink,
    reason: raw.reason,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_interviews")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Interview was not found.");
  if (before.status !== "SCHEDULED") {
    throw new AppError("VALIDATION_ERROR", "Only scheduled interviews can be rescheduled.");
  }
  const timeZone = await getInstitutionTimezone(ctx.session.user.institution_id);
  const scheduledAt = resolveInterviewScheduleInstant(data.scheduledAt, timeZone);
  const replacementLink = meetingLinkForReschedule(
    data.meetingLink,
    null,
  );
  const meetingLink = meetingLinkForReschedule(
    data.meetingLink,
    (before.meeting_link as string | null) ?? null,
  );
  if (data.mode === "ONLINE" && !meetingLink) {
    throw new AppError("VALIDATION_ERROR", "Meeting link is required for online interviews.", {
      fieldErrors: { meetingLink: "Enter a safe https meeting link." },
    });
  }

  const { data: row, error } = await supabase
    .from("admission_interviews")
    .update({
      scheduled_at: scheduledAt,
      mode: data.mode,
      venue: data.venue,
      ...(replacementLink ? { meeting_link: replacementLink } : {}),
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);

  await writeInterviewEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    interviewId: row!.id,
    eventType: "INTERVIEW_RESCHEDULED",
    fromStatus: before.status,
    toStatus: row!.status,
    reason: data.reason,
    performedBy: ctx.session.user.id,
  });
  await audit(
    ctx.session,
    "INTERVIEW_RESCHEDULED",
    row!.id,
    { id: before.id, scheduled_at: before.scheduled_at },
    { id: row!.id, scheduled_at: row!.scheduled_at },
  );
  void import("@/server/services/notifications/admissions-events").then(
    ({ flushNotificationsForAggregateBestEffort }) =>
      flushNotificationsForAggregateBestEffort(ctx.session.user.institution_id, row!.id),
  );
  return row as AdmissionInterview;
}

export async function cancelInterview(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewCancelSchema, {
    id: raw.id,
    reason: raw.reason,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_interviews")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Interview was not found.");
  if (before.status !== "SCHEDULED" && before.status !== "IN_PROGRESS") {
    throw new AppError("VALIDATION_ERROR", "Only open interviews can be cancelled.");
  }

  const { data: row, error } = await supabase
    .from("admission_interviews")
    .update({
      status: "CANCELLED",
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);

  await writeInterviewEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    interviewId: row!.id,
    eventType: "INTERVIEW_CANCELLED",
    fromStatus: before.status,
    toStatus: "CANCELLED",
    reason: data.reason,
    performedBy: ctx.session.user.id,
  });
  await audit(
    ctx.session,
    "INTERVIEW_CANCELLED",
    row!.id,
    { id: before.id, status: before.status },
    { id: row!.id, status: row!.status },
  );
  return row as AdmissionInterview;
}

export async function markInterviewNoShow(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewIdSchema, { id: raw.id });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_interviews")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Interview was not found.");
  if (before.status !== "SCHEDULED" && before.status !== "IN_PROGRESS") {
    throw new AppError("VALIDATION_ERROR", "Only open interviews can be marked no-show.");
  }

  const { data: row, error } = await supabase
    .from("admission_interviews")
    .update({
      status: "NO_SHOW",
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);

  await writeInterviewEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    interviewId: row!.id,
    eventType: "INTERVIEW_NO_SHOW",
    fromStatus: before.status,
    toStatus: "NO_SHOW",
    performedBy: ctx.session.user.id,
  });
  await audit(
    ctx.session,
    "INTERVIEW_NO_SHOW",
    row!.id,
    { id: before.id, status: before.status },
    { id: row!.id, status: row!.status },
  );
  return row as AdmissionInterview;
}

export async function startInterview(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewIdSchema, { id: raw.id });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_interviews")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Interview was not found.");
  if (before.status !== "SCHEDULED") {
    throw new AppError("VALIDATION_ERROR", "Only scheduled interviews can be started.");
  }

  const { data: row, error } = await supabase
    .from("admission_interviews")
    .update({
      status: "IN_PROGRESS",
      started_at: new Date().toISOString(),
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);

  await writeInterviewEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    interviewId: row!.id,
    eventType: "INTERVIEW_STARTED",
    fromStatus: before.status,
    toStatus: "IN_PROGRESS",
    performedBy: ctx.session.user.id,
  });
  await audit(
    ctx.session,
    "INTERVIEW_STARTED",
    row!.id,
    { id: before.id, status: before.status },
    { id: row!.id, status: row!.status },
  );
  return row as AdmissionInterview;
}

export async function finalizeInterview(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionInterviewFinalizeSchema, {
    id: raw.id,
    recommendation: raw.recommendation,
    remarks: raw.remarks,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("finalize_admission_interview", {
    p_interview_id: data.id,
    p_recommendation: data.recommendation,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  const interview = (Array.isArray(row) ? row[0] : row) as AdmissionInterview;
  void import("@/server/services/notifications/admissions-events").then(
    ({ flushNotificationsForAggregateBestEffort }) =>
      flushNotificationsForAggregateBestEffort(ctx.session.user.institution_id, interview.id),
  );
  return interview;
}

export async function getApplicationInterviewReadiness(
  applicationId: string,
): Promise<AdmissionInterviewReadiness> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: application } = await supabase
    .from("admission_applications")
    .select("id, admission_program_offering_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const [{ data: rounds }, { data: interviews }] = await Promise.all([
    supabase
      .from("admission_interview_rounds")
      .select("id, is_required, round_order, status")
      .eq("institution_id", institutionId)
      .eq("admission_program_offering_id", application.admission_program_offering_id)
      .eq("status", "ACTIVE")
      .eq("is_required", true)
      .order("round_order"),
    supabase
      .from("admission_interviews")
      .select("interview_round_id, status, final_recommendation, completed_at, attempt_number")
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .eq("status", "COMPLETED")
      .order("completed_at", { ascending: false }),
  ]);

  const requiredRounds = rounds?.length ?? 0;
  const completedRoundIds = new Set(
    (interviews ?? []).map((row) => row.interview_round_id as string),
  );
  const completedRequiredRounds = (rounds ?? []).filter((row) =>
    completedRoundIds.has(row.id),
  ).length;
  const allRequiredComplete =
    requiredRounds > 0 ? completedRequiredRounds >= requiredRounds : true;
  const latestRecommendation =
    ((interviews?.[0]?.final_recommendation as AdmissionInterviewFinalRecommendation | null) ??
      null);

  let summary: string;
  if (requiredRounds === 0) {
    summary = "No required interview rounds are configured for this programme.";
  } else if (allRequiredComplete) {
    summary = "All required interview rounds are complete.";
  } else {
    summary = `${completedRequiredRounds} of ${requiredRounds} required interview rounds completed.`;
  }

  return {
    requiredRounds,
    completedRequiredRounds,
    allRequiredComplete,
    latestRecommendation,
    summary,
  };
}

export async function listEligiblePanelMembers() {
  requireConfigured();
  const ctx = await requireAdmissionsInterviewScheduler();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admissions_staff_memberships")
    .select(
      "id, user_id, role_code, status, users!admissions_staff_memberships_user_id_fkey!inner (full_name, email, status)",
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "ACTIVE")
    .in("role_code", [
      "PANEL_MEMBER",
      "ADMISSIONS_ADMIN",
      "ADMISSIONS_MANAGER",
      "APPLICATION_REVIEWER",
    ])
    .order("updated_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");

  const staff = (data ?? [])
    .map((row) => {
      const user = one(
        row.users as
          | { full_name: string; email: string; status: string }
          | { full_name: string; email: string; status: string }[]
          | null,
      );
      if (!user || user.status !== "ACTIVE") return null;
      return {
        membershipId: row.id as string,
        userId: row.user_id as string,
        roleCode: row.role_code as string,
        fullName: user.full_name,
        email: user.email,
        department: null as string | null,
        designation: null as string | null,
        source: "STAFF" as const,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row != null);

  const facultyResult = await supabase.rpc("list_interview_faculty_candidates");
  if (
    facultyResult.error &&
    facultyResult.error.code !== "PGRST202" &&
    !/does not exist|42883/i.test(facultyResult.error.message ?? "")
  ) {
    throw new AppError("INTERNAL_ERROR");
  }
  const staffIds = new Set(staff.map((member) => member.userId));
  const facultyRows = (facultyResult.data ?? []) as Array<{
    faculty_profile_id?: string;
    user_id?: string | null;
    full_name?: string | null;
    department?: string | null;
    designation?: string | null;
  }>;
  const faculty = facultyRows
    .map((record) => {
      const userId = record.user_id?.trim() ?? "";
      const fullName = record.full_name?.trim() ?? "";
      if (!userId || !fullName || staffIds.has(userId)) return null;
      return {
        membershipId: record.faculty_profile_id ?? userId,
        userId,
        roleCode: "FACULTY",
        fullName,
        email: "",
        department: record.department?.trim() || null,
        designation: record.designation?.trim() || null,
        source: "FACULTY" as const,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row != null);

  return [...staff, ...faculty];
}
