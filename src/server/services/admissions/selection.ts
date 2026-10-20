import "server-only";

import type { BusinessJourneySnapshot } from "@/lib/admissions/business-journey";
import {
  classifySelectedStudentScope,
  resolveAuthoritativeOffer,
  selectedStudentConfirmationLabel,
  selectedStudentNextAction,
  SELECTED_UNIVERSITY_UNSET,
} from "@/lib/admissions/selected-students-queue";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  admissionSelectedStudentsListQuerySchema,
  admissionSelectionDecisionSchema,
  admissionsListOffset,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import {
  requireAdmissionsSelectionManager,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import { getApplicationInterviewReadiness } from "@/server/services/admissions/interviews";
import type {
  AdmissionApplicationSelectionPanel,
  AdmissionApplicationStatus,
  AdmissionConfirmationStatus,
  AdmissionEligibilityReviewStatus,
  AdmissionOfferStatus,
  AdmissionSelectedStudentListItem,
  AdmissionSelectionDecision,
  AdmissionSelectionDecisionStatus,
  AdmissionSelectionEvent,
  AdmissionSelectionReadiness,
} from "@/types/admissions";
import {
  admissionApplicantDisplayName,
  isAdmissionOfferLogicallyExpired,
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

function mapWriteError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Selection decision was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions selection mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

async function areRequiredAssessmentsPassed(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  applicationId: string,
  offeringId: string,
): Promise<{ ready: boolean; summary: string }> {
  const { data: mappings, error } = await supabase
    .from("admission_program_assessments")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", offeringId)
    .eq("status", "ACTIVE")
    .eq("requirement_level", "REQUIRED");
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!mappings?.length) {
    return { ready: true, summary: "No required assessments configured." };
  }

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
  const passed = results.filter(Boolean).length;
  const ready = results.every(Boolean);
  return {
    ready,
    summary: ready
      ? `All ${mappings.length} required assessment(s) passed.`
      : `${passed} of ${mappings.length} required assessment(s) passed.`,
  };
}

export async function getSelectionReadiness(
  applicationId: string,
): Promise<AdmissionSelectionReadiness> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id, status, admission_program_offering_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const [documentChecklist, { data: review }, assessment, interview] = await Promise.all([
    getApplicationDocumentChecklist(applicationId),
    supabase
      .from("admission_eligibility_reviews")
      .select("status, conditions")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    areRequiredAssessmentsPassed(
      supabase,
      institutionId,
      applicationId,
      application.admission_program_offering_id,
    ),
    getApplicationInterviewReadiness(applicationId),
  ]);

  const applicationReady = application.status === "SUBMITTED";
  const documentsReady = documentChecklist.completeness.state === "COMPLETE";
  const eligibilityStatus =
    (review?.status as AdmissionEligibilityReviewStatus | undefined) ?? null;
  const eligibilityReady =
    eligibilityStatus === "ELIGIBLE" || eligibilityStatus === "CONDITIONALLY_ELIGIBLE";
  const assessmentReady = assessment.ready;
  const interviewReady = interview.allRequiredComplete;

  const blockers: string[] = [];
  if (!applicationReady) blockers.push("Application must be submitted.");
  if (!documentsReady) blockers.push("Required documents are not complete.");
  if (!eligibilityReady) blockers.push("Eligibility must be ELIGIBLE or CONDITIONALLY_ELIGIBLE.");
  if (!assessmentReady) blockers.push("Required assessments must be passed.");
  if (!interviewReady) blockers.push("Required interviews must be complete.");

  const ready =
    applicationReady &&
    documentsReady &&
    eligibilityReady &&
    assessmentReady &&
    interviewReady;

  return {
    applicationReady,
    documentsReady,
    eligibilityReady,
    assessmentReady,
    interviewReady,
    ready,
    applicationStatus: application.status,
    documentsSummary: documentChecklist.completeness.summary,
    eligibilityStatus,
    eligibilityCondition: (review?.conditions as string | null | undefined) ?? null,
    assessmentSummary: assessment.summary,
    interviewSummary: interview.summary,
    interviewRecommendation: interview.latestRecommendation,
    blockers,
  };
}

export async function getSelectionDecision(
  applicationId: string,
): Promise<AdmissionSelectionDecision | null> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("admission_selection_decisions")
    .select("*")
    .eq("application_id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data as AdmissionSelectionDecision | null) ?? null;
}

export async function ensurePendingDecision(
  applicationId: string,
): Promise<AdmissionSelectionDecision> {
  requireConfigured();
  const ctx = await requireAdmissionsSelectionManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const existing = await getSelectionDecision(applicationId);
  if (existing) return existing;

  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const { data, error } = await supabase
    .from("admission_selection_decisions")
    .insert({
      institution_id: institutionId,
      application_id: applicationId,
      decision: "PENDING",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      const again = await getSelectionDecision(applicationId);
      if (again) return again;
    }
    mapWriteError(error);
  }
  return data as AdmissionSelectionDecision;
}

export async function makeSelectionDecision(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSelectionManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionSelectionDecisionSchema, {
    applicationId: raw.applicationId,
    decision: raw.decision,
    decisionReason: raw.decisionReason,
    remarks: raw.remarks,
  });

  if (data.decision === "SELECTED") {
    const readiness = await getSelectionReadiness(data.applicationId);
    if (!readiness.ready) {
      throw new AppError(
        "VALIDATION_ERROR",
        readiness.blockers[0] ?? "Application is not ready for selection.",
      );
    }
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("make_admission_selection_decision", {
    p_application_id: data.applicationId,
    p_decision: data.decision,
    p_decision_reason: data.decisionReason ?? null,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionSelectionDecision;
}

export async function listSelectionEvents(
  applicationId: string,
): Promise<AdmissionSelectionEvent[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("admission_selection_events")
    .select("*")
    .eq("application_id", applicationId)
    .eq("institution_id", institutionId)
    .order("performed_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionSelectionEvent[];
}

export async function getApplicationSelectionPanel(
  applicationId: string,
): Promise<AdmissionApplicationSelectionPanel> {
  requireConfigured();
  await requireAdmissionsUser();

  const [readiness, decision, events] = await Promise.all([
    getSelectionReadiness(applicationId),
    getSelectionDecision(applicationId),
    listSelectionEvents(applicationId),
  ]);

  return {
    readiness,
    decision,
    events,
    interviewRecommendation: readiness.interviewRecommendation,
  };
}

const SELECTED_STUDENTS_LIST_SELECT = `
  id, application_id, decision, decided_at, updated_at, created_at,
  admission_applications!admission_selection_decisions_application_id_fkey!inner (
    id, application_number, status, awarding_university_id, admission_program_offering_id,
    applicant_id, updated_at, created_at,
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
    const endTs = /^\d{4}-\d{2}-\d{2}$/.test(to) ? end + 24 * 60 * 60 * 1000 - 1 : end;
    if (ts > endTs) return false;
  }
  return true;
}

function sortSelectedStudentRows(
  rows: AdmissionSelectedStudentListItem[],
): AdmissionSelectedStudentListItem[] {
  return [...rows].sort((a, b) => {
    const aTs = a.selection_decided_at ? Date.parse(a.selection_decided_at) : 0;
    const bTs = b.selection_decided_at ? Date.parse(b.selection_decided_at) : 0;
    if (aTs !== bTs) return bTs - aTs;
    return a.application_number.localeCompare(b.application_number);
  });
}

const SELECTED_SEARCH_PAGE_SIZE = 1000;
/** Keep PostgREST `.in()` URL length bounded without truncating the candidate set. */
const SELECTED_SEARCH_IN_CHUNK = 150;

function chunkIds(ids: string[], size: number): string[][] {
  if (ids.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

/**
 * Resolve institution-scoped application IDs for Selected Students search.
 * Queries applications/applicants directly — never nested filters on
 * admission_selection_decisions. Returns every match (paginated; not capped).
 */
async function resolveSelectedStudentsSearchApplicationIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  rawSearch: string,
): Promise<string[]> {
  const term = sanitizeSearchTerm(rawSearch);
  if (!term) return [];

  const applicantFilters = postgrestIlikeOr(
    ["first_name", "middle_name", "last_name", "email", "mobile"],
    term,
  );
  const applicationNumberFilter = postgrestIlikeOr(["application_number"], term);
  if (!applicantFilters && !applicationNumberFilter) return [];

  const applicantIds: string[] = [];
  if (applicantFilters) {
    for (let from = 0; ; from += SELECTED_SEARCH_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("admission_applicants")
        .select("id")
        .eq("institution_id", institutionId)
        .or(applicantFilters)
        .order("id", { ascending: true })
        .range(from, from + SELECTED_SEARCH_PAGE_SIZE - 1);
      if (error) {
        logger.error("Selected students applicant search failed", {
          code: error.code ?? "UNKNOWN",
        });
        throw new AppError("INTERNAL_ERROR");
      }
      const page = data ?? [];
      for (const row of page) applicantIds.push(String(row.id));
      if (page.length < SELECTED_SEARCH_PAGE_SIZE) break;
    }
  }

  const applicationIds = new Set<string>();

  if (applicationNumberFilter) {
    for (let from = 0; ; from += SELECTED_SEARCH_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("admission_applications")
        .select("id")
        .eq("institution_id", institutionId)
        .or(applicationNumberFilter)
        .order("id", { ascending: true })
        .range(from, from + SELECTED_SEARCH_PAGE_SIZE - 1);
      if (error) {
        logger.error("Selected students application-number search failed", {
          code: error.code ?? "UNKNOWN",
        });
        throw new AppError("INTERNAL_ERROR");
      }
      const page = data ?? [];
      for (const row of page) applicationIds.add(String(row.id));
      if (page.length < SELECTED_SEARCH_PAGE_SIZE) break;
    }
  }

  for (const applicantChunk of chunkIds(applicantIds, SELECTED_SEARCH_IN_CHUNK)) {
    for (let from = 0; ; from += SELECTED_SEARCH_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("admission_applications")
        .select("id")
        .eq("institution_id", institutionId)
        .in("applicant_id", applicantChunk)
        .order("id", { ascending: true })
        .range(from, from + SELECTED_SEARCH_PAGE_SIZE - 1);
      if (error) {
        logger.error("Selected students applicant-linked application search failed", {
          code: error.code ?? "UNKNOWN",
        });
        throw new AppError("INTERNAL_ERROR");
      }
      const page = data ?? [];
      for (const row of page) applicationIds.add(String(row.id));
      if (page.length < SELECTED_SEARCH_PAGE_SIZE) break;
    }
  }

  return [...applicationIds];
}

export type SelectedStudentsListCounts = {
  ACTIVE: number;
  HISTORY: number;
  AWAITING_OFFER: number;
  OFFER_OPEN: number;
  OFFER_ACCEPTED: number;
};

export type SelectedStudentsListResult = {
  rows: AdmissionSelectedStudentListItem[];
  total: number;
  page: number;
  pageSize: number;
  counts: SelectedStudentsListCounts;
};

/**
 * Operational Selected Students workspace list.
 * Source of truth: admission_selection_decisions.decision = SELECTED.
 * One row per application; offers are resolved authoritatively (no join duplication).
 * Does not mutate selection, offer, or confirmation lifecycles.
 */
export async function listSelectedStudents(
  input: unknown = {},
): Promise<SelectedStudentsListResult> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionSelectedStudentsListQuerySchema, input ?? {});
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);

  const emptyCounts: SelectedStudentsListCounts = {
    ACTIVE: 0,
    HISTORY: 0,
    AWAITING_OFFER: 0,
    OFFER_OPEN: 0,
    OFFER_ACCEPTED: 0,
  };

  let searchApplicationIds: string[] | null = null;
  if (query.search) {
    searchApplicationIds = await resolveSelectedStudentsSearchApplicationIds(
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

  async function loadSelectedDecisionRows(
    applicationIdFilter: string[] | null,
  ): Promise<Record<string, unknown>[]> {
    const idChunks =
      applicationIdFilter == null
        ? [null]
        : chunkIds(applicationIdFilter, SELECTED_SEARCH_IN_CHUNK);
    const rows: Record<string, unknown>[] = [];

    for (const idChunk of idChunks) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
      let request: any = supabase
        .from("admission_selection_decisions")
        .select(SELECTED_STUDENTS_LIST_SELECT)
        .eq("institution_id", institutionId)
        .eq("decision", "SELECTED")
        .order("decided_at", { ascending: false });

      if (idChunk) {
        request = request.in("application_id", idChunk);
      }
      if (query.programmeId) {
        request = request.eq(
          "admission_applications.admission_program_offerings.programme_id",
          query.programmeId,
        );
      }
      if (query.intakeId) {
        request = request.eq(
          "admission_applications.admission_program_offerings.admission_intake_id",
          query.intakeId,
        );
      }
      if (query.awardingUniversityId === SELECTED_UNIVERSITY_UNSET) {
        request = request.is("admission_applications.awarding_university_id", null);
      } else if (query.awardingUniversityId) {
        request = request.eq(
          "admission_applications.awarding_university_id",
          query.awardingUniversityId,
        );
      }

      const { data, error } = await request;
      if (error) {
        logger.error("Selected students list load failed", {
          code: error.code ?? "UNKNOWN",
        });
        throw new AppError("INTERNAL_ERROR");
      }
      for (const row of data ?? []) {
        rows.push(row as Record<string, unknown>);
      }
    }

    return rows;
  }

  const decisionRows = await loadSelectedDecisionRows(searchApplicationIds);
  // One operational row per application (guard against unexpected duplicate decision rows).
  const byApplication = new Map<string, Record<string, unknown>>();
  for (const row of decisionRows) {
    const application = oneJoin(
      row.admission_applications as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    if (!application) continue;
    const applicationId = String(application.id);
    const existing = byApplication.get(applicationId);
    if (!existing) {
      byApplication.set(applicationId, row);
      continue;
    }
    const existingDecided = existing.decided_at
      ? Date.parse(String(existing.decided_at))
      : 0;
    const nextDecided = row.decided_at ? Date.parse(String(row.decided_at)) : 0;
    if (nextDecided >= existingDecided) {
      byApplication.set(applicationId, row);
    }
  }

  const uniqueDecisions = [...byApplication.values()];
  const applicationIds = [...byApplication.keys()];

  if (applicationIds.length === 0) {
    return {
      rows: [],
      total: 0,
      page: query.page,
      pageSize: query.pageSize,
      counts: emptyCounts,
    };
  }

  const [offersResult, confirmationsResult, handoversResult, leadsResult] = await Promise.all([
    supabase
      .from("admission_offers")
      .select("id, application_id, offer_number, status, valid_until, version, created_at")
      .eq("institution_id", institutionId)
      .in("application_id", applicationIds),
    supabase
      .from("admission_confirmations")
      .select("id, application_id, status, confirmed_at, cancelled_at")
      .eq("institution_id", institutionId)
      .in("application_id", applicationIds),
    supabase
      .from("admission_student_handovers")
      .select("id, application_id, status, completed_at, updated_at")
      .eq("institution_id", institutionId)
      .in("application_id", applicationIds),
    supabase
      .from("admission_leads")
      .select(
        "converted_application_id, assigned_to_user_id, users!admission_leads_assigned_to_user_id_fkey ( full_name )",
      )
      .eq("institution_id", institutionId)
      .in("converted_application_id", applicationIds),
  ]);

  if (offersResult.error) {
    logger.error("Selected students offers batch failed", {
      code: offersResult.error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  if (confirmationsResult.error) {
    logger.error("Selected students confirmations batch failed", {
      code: confirmationsResult.error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  if (handoversResult.error) {
    logger.error("Selected students handovers batch failed", {
      code: handoversResult.error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  if (leadsResult.error) {
    logger.error("Selected students leads batch failed", {
      code: leadsResult.error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const offersByApp = new Map<
    string,
    Array<{
      id: string;
      offer_number: string;
      status: AdmissionOfferStatus;
      valid_until: string | null;
    }>
  >();
  for (const row of offersResult.data ?? []) {
    const applicationId = String(row.application_id);
    const list = offersByApp.get(applicationId) ?? [];
    const status = row.status as AdmissionOfferStatus;
    const mapped = {
      id: String(row.id),
      offer_number: String(row.offer_number ?? ""),
      status,
      valid_until: (row.valid_until as string | null) ?? null,
    };
    // List path: logical expiry in-memory only (matches listOffers / listApplicationOffers).
    const effectiveStatus = isAdmissionOfferLogicallyExpired(mapped)
      ? ("EXPIRED" as AdmissionOfferStatus)
      : mapped.status;
    list.push({ ...mapped, status: effectiveStatus });
    offersByApp.set(applicationId, list);
  }

  const confirmationByApp = new Map<string, AdmissionConfirmationStatus | null>();
  for (const row of confirmationsResult.data ?? []) {
    const applicationId = String(row.application_id);
    const status = row.status as AdmissionConfirmationStatus;
    const existing = confirmationByApp.get(applicationId);
    // Prefer active CONFIRMED over CANCELLED history.
    if (existing === "CONFIRMED") continue;
    if (status === "CONFIRMED" || !existing) {
      confirmationByApp.set(applicationId, status);
    }
  }

  const handoverByApp = new Map<string, string | null>();
  for (const row of handoversResult.data ?? []) {
    const applicationId = String(row.application_id);
    const status = String(row.status ?? "");
    const existing = handoverByApp.get(applicationId);
    if (existing === "COMPLETED") continue;
    if (status === "COMPLETED" || !existing) {
      handoverByApp.set(applicationId, status);
    }
  }

  const counsellorByApp = new Map<string, { id: string | null; name: string | null }>();
  for (const row of leadsResult.data ?? []) {
    const appId = row.converted_application_id as string | null;
    if (!appId) continue;
    const user = oneJoin(
      row.users as { full_name: string } | { full_name: string }[] | null,
    );
    counsellorByApp.set(appId, {
      id: (row.assigned_to_user_id as string | null) ?? null,
      name: user?.full_name ?? null,
    });
  }

  const classified: AdmissionSelectedStudentListItem[] = [];
  const counts = { ...emptyCounts };

  for (const decisionRow of uniqueDecisions) {
    const application = oneJoin(
      decisionRow.admission_applications as
        | Record<string, unknown>
        | Record<string, unknown>[]
        | null,
    );
    if (!application) continue;

    const applicationId = String(application.id);
    const applicationStatus = String(application.status) as AdmissionApplicationStatus;
    const confirmationStatus = confirmationByApp.get(applicationId) ?? null;
    const handoverStatus = handoverByApp.get(applicationId) ?? null;

    const scope = classifySelectedStudentScope({
      selectionDecision: "SELECTED",
      applicationStatus,
      confirmationStatus,
      handoverStatus,
    });
    if (!scope) continue;

    const offerResolution = resolveAuthoritativeOffer(offersByApp.get(applicationId) ?? []);
    const counsellor = counsellorByApp.get(applicationId) ?? { id: null, name: null };

    if (query.counsellorId && counsellor.id !== query.counsellorId) {
      continue;
    }

    const selectedAt = (decisionRow.decided_at as string | null) ?? null;
    if (
      (query.selectedFrom || query.selectedTo) &&
      !inDateRange(selectedAt, query.selectedFrom, query.selectedTo)
    ) {
      continue;
    }

    const applicant = oneJoin(
      application.admission_applicants as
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
      application.admission_program_offerings as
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
      application.admission_awarding_universities as
        | { code: string; name: string }
        | { code: string; name: string }[]
        | null,
    );

    const snapshot: BusinessJourneySnapshot = {
      applicationStatus,
      documentsState: null,
      eligibilityStatus: null,
      assessmentState: "pending",
      interviewState: "pending",
      counsellorDiscussionStatus: null,
      selectionDecision: "SELECTED",
      feeDiscussionStatus: null,
      offerStatus: offerResolution.offerStatus,
      confirmationStatus,
      handoverStatus,
    };

    const item: AdmissionSelectedStudentListItem = {
      application_id: applicationId,
      application_number: String(application.application_number ?? ""),
      student_name: applicant ? admissionApplicantDisplayName(applicant) : "—",
      programme_id: programme?.id ?? null,
      programme_code: programme?.code ?? "",
      programme_name: programme?.name ?? "",
      intake_id: intake?.id ?? null,
      intake_code: intake?.code ?? "",
      awarding_university_id: (application.awarding_university_id as string | null) ?? null,
      awarding_university_name: university?.name ?? null,
      awarding_university_code: university?.code ?? null,
      selection_decision: "SELECTED" as AdmissionSelectionDecisionStatus,
      selection_decided_at: selectedAt,
      offer_id: offerResolution.offerId,
      offer_number: offerResolution.offerNumber,
      offer_status: offerResolution.offerStatus,
      offer_bucket: offerResolution.bucket,
      confirmation_status: confirmationStatus,
      confirmation_label: selectedStudentConfirmationLabel({
        confirmationStatus,
        handoverStatus,
      }),
      handover_status: handoverStatus,
      assigned_counsellor_id: counsellor.id,
      assigned_counsellor_name: counsellor.name,
      scope,
      next_action: selectedStudentNextAction({
        scope,
        offerBucket: offerResolution.bucket,
        snapshot,
      }),
    };

    counts[scope] += 1;
    if (scope === "ACTIVE") {
      counts[offerResolution.bucket] += 1;
    }
    classified.push(item);
  }

  const filtered = classified.filter((row) => {
    if (row.scope !== query.scope) return false;
    if (query.scope === "ACTIVE" && query.offerBucket) {
      return row.offer_bucket === query.offerBucket;
    }
    return true;
  });
  const sorted = sortSelectedStudentRows(filtered);
  const rows = sorted.slice(from, from + query.pageSize);

  return {
    rows,
    total: sorted.length,
    page: query.page,
    pageSize: query.pageSize,
    counts,
  };
}
