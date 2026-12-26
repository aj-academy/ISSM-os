import "server-only";

import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import { chunkIds, APPLICATION_SEARCH_ID_CHUNK } from "@/lib/admissions/application-search";
import {
  classifyMissingRequiredQueue,
  classifyNeedsSchedulingQueue,
  normalizeOperationalQueueUniversityId,
  OPERATIONAL_QUEUE_LIMIT,
  OPERATIONAL_QUEUE_UNIVERSITY_UNSET,
} from "@/lib/admissions/operational-queue";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  ADMISSION_APPLICATION_DOCUMENT_STATUS_LABELS,
  ADMISSION_ASSESSMENT_ATTEMPT_STATUS_LABELS,
  ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS,
  admissionApplicantDisplayName,
  type AdmissionApplicationDocumentStatus,
  type AdmissionAssessmentAttemptStatus,
  type AdmissionEligibilityReviewStatus,
} from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export type DocumentQueueBucket = "AWAITING_REVIEW" | "REJECTED" | "MISSING_REQUIRED";
export type EligibilityQueueBucket = "PENDING" | "IN_REVIEW" | "INFORMATION_REQUIRED";
export type AssessmentQueueBucket =
  | "NEEDS_SCHEDULING"
  | "UPCOMING"
  | "AWAITING_RESULT"
  | "COMPLETED";

export type OperationalQueueRow = {
  applicationId: string;
  applicationNumber: string;
  applicantName: string;
  programmeName: string;
  statusLabel: string;
  updatedAt: string;
  href: string;
};

const QUEUE_LIMIT = OPERATIONAL_QUEUE_LIMIT;
const CURRENT_DOCUMENT_PAGE_SIZE = 500;

const APPLICATION_ENRICH_SELECT = `
  id,
  application_number,
  updated_at,
  admission_program_offering_id,
  admission_applicants!admission_applications_applicant_id_fkey!inner (
    first_name, middle_name, last_name
  ),
  admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner (
    programmes!admission_program_offerings_programme_id_fkey!inner ( name )
  )
`;

type ApplicantJoin = {
  first_name: string;
  middle_name: string | null;
  last_name: string;
};

type OfferingJoin = {
  programmes: { name: string } | { name: string }[] | null;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function mapEnrichedApplication(row: Record<string, unknown>): {
  applicationId: string;
  applicationNumber: string;
  applicantName: string;
  programmeName: string;
  updatedAt: string;
  offeringId: string;
} {
  const applicant = one(row.admission_applicants as ApplicantJoin | ApplicantJoin[] | null);
  const offering = one(row.admission_program_offerings as OfferingJoin | OfferingJoin[] | null);
  const programme = one(offering?.programmes ?? null);
  return {
    applicationId: row.id as string,
    applicationNumber: (row.application_number as string) ?? "",
    applicantName: applicant
      ? admissionApplicantDisplayName(applicant)
      : "Applicant",
    programmeName: programme?.name ?? "—",
    updatedAt: (row.updated_at as string) ?? "",
    offeringId: (row.admission_program_offering_id as string) ?? "",
  };
}

async function hydrateApplications(
  institutionId: string,
  applicationIds: string[],
): Promise<Map<string, ReturnType<typeof mapEnrichedApplication>>> {
  const map = new Map<string, ReturnType<typeof mapEnrichedApplication>>();
  if (applicationIds.length === 0) return map;
  const supabase = await createAuthenticatedServerClient();
  const unique = [...new Set(applicationIds)];
  const { data, error } = await supabase
    .from("admission_applications")
    .select(APPLICATION_ENRICH_SELECT)
    .eq("institution_id", institutionId)
    .in("id", unique);
  if (error) {
    logger.error("Operational queue application hydrate failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  for (const row of data ?? []) {
    const mapped = mapEnrichedApplication(row as Record<string, unknown>);
    map.set(mapped.applicationId, mapped);
  }
  return map;
}

function toDocumentQueueRow(
  app: ReturnType<typeof mapEnrichedApplication>,
  statusLabel: string,
  updatedAt: string,
): OperationalQueueRow {
  return {
    applicationId: app.applicationId,
    applicationNumber: app.applicationNumber,
    applicantName: app.applicantName,
    programmeName: app.programmeName,
    statusLabel,
    updatedAt,
    href: `/admissions/applications/${app.applicationId}?tab=documents`,
  };
}

function toEligibilityQueueRow(
  app: ReturnType<typeof mapEnrichedApplication>,
  statusLabel: string,
  updatedAt: string,
): OperationalQueueRow {
  return {
    applicationId: app.applicationId,
    applicationNumber: app.applicationNumber,
    applicantName: app.applicantName,
    programmeName: app.programmeName,
    statusLabel,
    updatedAt,
    href: `/admissions/applications/${app.applicationId}?tab=eligibility`,
  };
}

function toAssessmentQueueRow(
  app: ReturnType<typeof mapEnrichedApplication>,
  statusLabel: string,
  updatedAt: string,
): OperationalQueueRow {
  return {
    applicationId: app.applicationId,
    applicationNumber: app.applicationNumber,
    applicantName: app.applicantName,
    programmeName: app.programmeName,
    statusLabel,
    updatedAt,
    href: `/admissions/applications/${app.applicationId}?tab=assessment`,
  };
}

function sortByUpdatedAtDesc(rows: OperationalQueueRow[]) {
  return rows.sort((a, b) => {
    const aTime = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
    const bTime = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
    return bTime - aTime;
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
function applyEmbeddedUniversityFilter(request: any, awardingUniversityId: string): any {
  if (awardingUniversityId === OPERATIONAL_QUEUE_UNIVERSITY_UNSET) {
    return request.is("admission_applications.awarding_university_id", null);
  }
  if (awardingUniversityId) {
    return request.eq("admission_applications.awarding_university_id", awardingUniversityId);
  }
  return request;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
function applyApplicationUniversityFilter(request: any, awardingUniversityId: string): any {
  if (awardingUniversityId === OPERATIONAL_QUEUE_UNIVERSITY_UNSET) {
    return request.is("awarding_university_id", null);
  }
  if (awardingUniversityId) {
    return request.eq("awarding_university_id", awardingUniversityId);
  }
  return request;
}

type QueuePageError = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
};

async function collectQueuePages<T extends { id: string }>(
  label: string,
  countQuery: PromiseLike<{ count: number | null; error: QueuePageError | null }>,
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: QueuePageError | null }>,
): Promise<T[]> {
  const { count, error: countError } = await countQuery;
  if (countError) {
    logger.error(label, { code: countError.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  try {
    return await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await fetchPage(from, to);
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
        return { rows: data ?? [] };
      },
      {
        pageSize: CURRENT_DOCUMENT_PAGE_SIZE,
        expectedTotal: typeof count === "number" ? count : null,
      },
    );
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error(label, {
        message: error.message,
        code: error.causeError?.code ?? error.code,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    throw error;
  }
}

/**
 * Document operational queues for managers/admins.
 * Uses admission_application_documents.document_status and
 * admission_document_requirements for MISSING_REQUIRED.
 */
export async function listDocumentQueue(input: {
  queue: DocumentQueueBucket;
  awardingUniversityId?: string;
}): Promise<OperationalQueueRow[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const awardingUniversityId = normalizeOperationalQueueUniversityId(input.awardingUniversityId);

  if (input.queue === "AWAITING_REVIEW" || input.queue === "REJECTED") {
    const statuses: AdmissionApplicationDocumentStatus[] =
      input.queue === "AWAITING_REVIEW" ? ["UPLOADED", "UNDER_REVIEW"] : ["REJECTED"];
    const documentSelect = awardingUniversityId
      ? "application_id, document_status, updated_at, admission_applications!admission_application_documents_application_id_fkey!inner(awarding_university_id)"
      : "application_id, document_status, updated_at";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic university embed is outside the generated select parser
    let documentQuery: any = supabase
      .from("admission_application_documents")
      .select(documentSelect)
      .eq("institution_id", institutionId)
      .eq("is_current", true)
      .in("document_status", statuses);
    documentQuery = applyEmbeddedUniversityFilter(documentQuery, awardingUniversityId);
    const { data, error } = await documentQuery
      .order("updated_at", { ascending: false })
      .limit(QUEUE_LIMIT * 3);
    if (error) {
      logger.error("Document queue list failed", { code: error.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }

    const latestByApp = new Map<
      string,
      { document_status: AdmissionApplicationDocumentStatus; updated_at: string }
    >();
    const documentRows = (data ?? []) as Array<{
      application_id: string;
      document_status: AdmissionApplicationDocumentStatus;
      updated_at: string;
    }>;
    for (const row of documentRows) {
      const appId = row.application_id;
      if (latestByApp.has(appId)) continue;
      latestByApp.set(appId, {
        document_status: row.document_status,
        updated_at: row.updated_at,
      });
    }

    const apps = await hydrateApplications(institutionId, [...latestByApp.keys()]);
    const rows: OperationalQueueRow[] = [];
    for (const [appId, doc] of latestByApp) {
      const app = apps.get(appId);
      if (!app) continue;
      const label =
        input.queue === "AWAITING_REVIEW"
          ? ADMISSION_APPLICATION_DOCUMENT_STATUS_LABELS[doc.document_status] ??
            "Awaiting review"
          : ADMISSION_APPLICATION_DOCUMENT_STATUS_LABELS.REJECTED;
      rows.push(toDocumentQueueRow(app, label, doc.updated_at));
    }
    return sortByUpdatedAtDesc(rows).slice(0, QUEUE_LIMIT);
  }

  // MISSING_REQUIRED: university-scoped submitted apps first, then the existing
  // candidate cap. Current documents for those apps are loaded in full.
  let applicationQuery = supabase
    .from("admission_applications")
    .select(APPLICATION_ENRICH_SELECT)
    .eq("institution_id", institutionId)
    .eq("status", "SUBMITTED");
  applicationQuery = applyApplicationUniversityFilter(applicationQuery, awardingUniversityId);
  const { data: applications, error: appsError } = await applicationQuery
    .order("updated_at", { ascending: false })
    .limit(QUEUE_LIMIT * 2);
  if (appsError) {
    logger.error("Document missing-required queue failed", { code: appsError.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const candidates = (applications ?? []).map((row) =>
    mapEnrichedApplication(row as Record<string, unknown>),
  );
  const requirementRows = await collectQueuePages<{
    id: string;
    admission_program_offering_id: string;
    document_type_id: string;
  }>(
    "Document requirement fetch failed",
    supabase
      .from("admission_document_requirements")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .eq("requirement_level", "REQUIRED"),
    (from, to) =>
      supabase
        .from("admission_document_requirements")
        .select("id, admission_program_offering_id, document_type_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .eq("requirement_level", "REQUIRED")
        .order("id", { ascending: true })
        .range(from, to),
  );
  const requiredByOffering = new Map<string, string[]>();
  for (const req of requirementRows) {
    const list = requiredByOffering.get(req.admission_program_offering_id) ?? [];
    list.push(req.document_type_id);
    requiredByOffering.set(req.admission_program_offering_id, list);
  }

  const docsByApp = new Map<string, Set<string>>();
  for (const ids of chunkIds(
    candidates.map((candidate) => candidate.applicationId),
    APPLICATION_SEARCH_ID_CHUNK,
  )) {
    const documentRows = await collectQueuePages<{
      id: string;
      application_id: string;
      document_type_id: string;
    }>(
      "Current document fetch failed",
      supabase
        .from("admission_application_documents")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("is_current", true)
        .in("application_id", ids),
      (from, to) =>
        supabase
          .from("admission_application_documents")
          .select("id, application_id, document_type_id")
          .eq("institution_id", institutionId)
          .eq("is_current", true)
          .in("application_id", ids)
          .order("id", { ascending: true })
          .range(from, to),
    );
    for (const doc of documentRows) {
      const set = docsByApp.get(doc.application_id) ?? new Set<string>();
      set.add(doc.document_type_id);
      docsByApp.set(doc.application_id, set);
    }
  }

  const missing = classifyMissingRequiredQueue({
    candidates: candidates.map((candidate) => ({
      ...candidate,
      offeringId: candidate.offeringId,
      updatedAt: candidate.updatedAt,
    })),
    requiredTypeIdsByOffering: requiredByOffering,
    currentTypeIdsByApplication: docsByApp,
    limit: QUEUE_LIMIT,
  });
  return sortByUpdatedAtDesc(
    missing.map((candidate) =>
      toDocumentQueueRow(
        candidate,
        candidate.missingCount === 1
          ? "1 required document missing"
          : `${candidate.missingCount} required documents missing`,
        candidate.updatedAt,
      ),
    ),
  );
}

/**
 * Eligibility operational queues.
 * INFORMATION_REQUIRED maps to DB status PENDING_INFORMATION.
 */
export async function listEligibilityQueue(input: {
  queue: EligibilityQueueBucket;
  awardingUniversityId?: string;
}): Promise<OperationalQueueRow[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const awardingUniversityId = normalizeOperationalQueueUniversityId(input.awardingUniversityId);

  const statusMap: Record<EligibilityQueueBucket, AdmissionEligibilityReviewStatus> = {
    PENDING: "PENDING",
    IN_REVIEW: "IN_REVIEW",
    INFORMATION_REQUIRED: "PENDING_INFORMATION",
  };
  const dbStatus = statusMap[input.queue];
  const reviewSelect = awardingUniversityId
    ? "application_id, status, updated_at, admission_applications!admission_eligibility_reviews_application_id_fkey!inner(awarding_university_id)"
    : "application_id, status, updated_at";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic university embed is outside the generated select parser
  let reviewQuery: any = supabase
    .from("admission_eligibility_reviews")
    .select(reviewSelect)
    .eq("institution_id", institutionId)
    .eq("status", dbStatus);
  reviewQuery = applyEmbeddedUniversityFilter(reviewQuery, awardingUniversityId);
  const { data, error } = await reviewQuery
    .order("updated_at", { ascending: false })
    .limit(QUEUE_LIMIT);
  if (error) {
    logger.error("Eligibility queue list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const reviewRows = (data ?? []) as Array<{
    application_id: string;
    status: AdmissionEligibilityReviewStatus;
    updated_at: string | null;
  }>;
  const apps = await hydrateApplications(
    institutionId,
    reviewRows.map((row) => row.application_id),
  );

  const rows: OperationalQueueRow[] = [];
  const seen = new Set<string>();
  for (const row of reviewRows) {
    const applicationId = row.application_id as string;
    if (seen.has(applicationId)) continue;
    seen.add(applicationId);
    const app = apps.get(applicationId);
    if (!app) continue;
    const status = row.status;
    rows.push(
      toEligibilityQueueRow(
        app,
        ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[status] ?? status,
        row.updated_at ?? app.updatedAt,
      ),
    );
  }
  return sortByUpdatedAtDesc(rows);
}

/**
 * Assessment operational queues over admission_assessment_attempts
 * (scheduling lives on attempt.scheduled_at) and program assessment mappings
 * for NEEDS_SCHEDULING.
 */
export async function listAssessmentQueue(input: {
  queue: AssessmentQueueBucket;
  awardingUniversityId?: string;
}): Promise<OperationalQueueRow[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const nowIso = new Date().toISOString();
  const awardingUniversityId = normalizeOperationalQueueUniversityId(input.awardingUniversityId);

  if (input.queue === "NEEDS_SCHEDULING") {
    const reviewSelect = awardingUniversityId
      ? "application_id, updated_at, admission_applications!admission_eligibility_reviews_application_id_fkey!inner(awarding_university_id)"
      : "application_id, updated_at";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic university embed is outside the generated select parser
    let reviewQuery: any = supabase
      .from("admission_eligibility_reviews")
      .select(reviewSelect)
      .eq("institution_id", institutionId)
      .in("status", ["ELIGIBLE", "CONDITIONALLY_ELIGIBLE"]);
    reviewQuery = applyEmbeddedUniversityFilter(reviewQuery, awardingUniversityId);
    const { data: eligibleReviews, error: reviewError } = await reviewQuery
      .order("updated_at", { ascending: false })
      .limit(QUEUE_LIMIT * 2);
    if (reviewError) {
      logger.error("Assessment needs-scheduling queue failed", {
        code: reviewError.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }

    const reviewRows = (eligibleReviews ?? []) as Array<{
      application_id: string;
      updated_at: string;
    }>;
    const eligibleAppIds = reviewRows.map((row) => row.application_id);
    const apps = await hydrateApplications(institutionId, eligibleAppIds);
    const offeringIds = [
      ...new Set(
        eligibleAppIds
          .map((appId) => apps.get(appId)?.offeringId)
          .filter((offeringId): offeringId is string => !!offeringId),
      ),
    ];

    const requiredByOffering = new Map<string, string[]>();
    for (const ids of chunkIds(offeringIds, APPLICATION_SEARCH_ID_CHUNK)) {
      const mappingRows = await collectQueuePages<{
        id: string;
        admission_program_offering_id: string;
      }>(
        "Assessment mapping fetch failed",
        supabase
          .from("admission_program_assessments")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .in("admission_program_offering_id", ids)
          .eq("status", "ACTIVE")
          .eq("requirement_level", "REQUIRED"),
        (from, to) =>
          supabase
            .from("admission_program_assessments")
            .select("id, admission_program_offering_id")
            .eq("institution_id", institutionId)
            .in("admission_program_offering_id", ids)
            .eq("status", "ACTIVE")
            .eq("requirement_level", "REQUIRED")
            .order("id", { ascending: true })
            .range(from, to),
      );
      for (const mapping of mappingRows) {
        const list = requiredByOffering.get(mapping.admission_program_offering_id) ?? [];
        list.push(mapping.id);
        requiredByOffering.set(mapping.admission_program_offering_id, list);
      }
    }

    const covered = new Set<string>();
    for (const ids of chunkIds(eligibleAppIds, APPLICATION_SEARCH_ID_CHUNK)) {
      const attemptRows = await collectQueuePages<{
        id: string;
        application_id: string;
        program_assessment_id: string;
        attempt_status: string;
      }>(
        "Assessment attempt fetch failed",
        supabase
          .from("admission_assessment_attempts")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .in("application_id", ids)
          .in("attempt_status", ["SCHEDULED", "COMPLETED"]),
        (from, to) =>
          supabase
            .from("admission_assessment_attempts")
            .select("id, application_id, program_assessment_id, attempt_status")
            .eq("institution_id", institutionId)
            .in("application_id", ids)
            .in("attempt_status", ["SCHEDULED", "COMPLETED"])
            .order("id", { ascending: true })
            .range(from, to),
      );
      for (const attempt of attemptRows) {
        covered.add(`${attempt.application_id}:${attempt.program_assessment_id}`);
      }
    }

    const candidates = eligibleAppIds.flatMap((appId) => {
      const app = apps.get(appId);
      if (!app) return [];
      return [
        {
          ...app,
          updatedAt: reviewRows.find((row) => row.application_id === appId)?.updated_at ?? app.updatedAt,
        },
      ];
    });
    const needing = classifyNeedsSchedulingQueue({
      candidates,
      requiredMappingIdsByOffering: requiredByOffering,
      coveredAttemptKeys: covered,
      limit: QUEUE_LIMIT,
    });
    return sortByUpdatedAtDesc(
      needing.map((candidate) =>
        toAssessmentQueueRow(
          candidate,
          candidate.missingCount === 1
            ? "Needs scheduling"
            : `${candidate.missingCount} assessments need scheduling`,
          candidate.updatedAt,
        ),
      ),
    );
  }

  const attemptSelect = awardingUniversityId
    ? "application_id, attempt_status, result, scheduled_at, updated_at, admission_applications!admission_assessment_attempts_application_id_fkey!inner(awarding_university_id)"
    : "application_id, attempt_status, result, scheduled_at, updated_at";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic university embed is outside the generated select parser
  let attemptQuery: any = supabase
    .from("admission_assessment_attempts")
    .select(attemptSelect)
    .eq("institution_id", institutionId);
  attemptQuery = applyEmbeddedUniversityFilter(attemptQuery, awardingUniversityId);

  if (input.queue === "UPCOMING") {
    attemptQuery = attemptQuery
      .eq("attempt_status", "SCHEDULED")
      .gte("scheduled_at", nowIso);
  } else if (input.queue === "AWAITING_RESULT") {
    attemptQuery = attemptQuery
      .eq("attempt_status", "SCHEDULED")
      .lt("scheduled_at", nowIso);
  } else {
    attemptQuery = attemptQuery.eq("attempt_status", "COMPLETED");
  }

  const { data, error } = await attemptQuery
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(QUEUE_LIMIT * 3);
  if (error) {
    logger.error("Assessment queue list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const latestByApp = new Map<
    string,
    {
      attempt_status: AdmissionAssessmentAttemptStatus;
      updated_at: string;
      scheduled_at: string | null;
    }
  >();
  const attemptRows = (data ?? []) as Array<{
    application_id: string;
    attempt_status: AdmissionAssessmentAttemptStatus;
    updated_at: string;
    scheduled_at: string | null;
  }>;
  for (const row of attemptRows) {
    const appId = row.application_id;
    if (latestByApp.has(appId)) continue;
    latestByApp.set(appId, {
      attempt_status: row.attempt_status,
      updated_at: row.updated_at,
      scheduled_at: row.scheduled_at ?? null,
    });
  }

  const apps = await hydrateApplications(institutionId, [...latestByApp.keys()]);
  const rows: OperationalQueueRow[] = [];
  for (const [appId, attempt] of latestByApp) {
    const app = apps.get(appId);
    if (!app) continue;
    let label = ADMISSION_ASSESSMENT_ATTEMPT_STATUS_LABELS[attempt.attempt_status];
    if (input.queue === "UPCOMING") label = "Upcoming";
    else if (input.queue === "AWAITING_RESULT") label = "Awaiting result";
    else if (input.queue === "COMPLETED") label = "Completed";
    rows.push(toAssessmentQueueRow(app, label, attempt.updated_at));
  }
  return sortByUpdatedAtDesc(rows).slice(0, QUEUE_LIMIT);
}
