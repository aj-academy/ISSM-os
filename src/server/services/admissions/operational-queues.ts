import "server-only";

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
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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

const QUEUE_LIMIT = 200;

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

/**
 * Document operational queues for managers/admins.
 * Uses admission_application_documents.document_status and
 * admission_document_requirements for MISSING_REQUIRED.
 */
export async function listDocumentQueue(input: {
  queue: DocumentQueueBucket;
}): Promise<OperationalQueueRow[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  if (input.queue === "AWAITING_REVIEW" || input.queue === "REJECTED") {
    const statuses: AdmissionApplicationDocumentStatus[] =
      input.queue === "AWAITING_REVIEW" ? ["UPLOADED", "UNDER_REVIEW"] : ["REJECTED"];
    const { data, error } = await supabase
      .from("admission_application_documents")
      .select("application_id, document_status, updated_at")
      .eq("institution_id", institutionId)
      .eq("is_current", true)
      .in("document_status", statuses)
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
    for (const row of data ?? []) {
      const appId = row.application_id as string;
      if (latestByApp.has(appId)) continue;
      latestByApp.set(appId, {
        document_status: row.document_status as AdmissionApplicationDocumentStatus,
        updated_at: row.updated_at as string,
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

  // MISSING_REQUIRED: submitted apps with at least one ACTIVE REQUIRED requirement
  // that has no current document row for that document_type_id.
  const [{ data: applications, error: appsError }, { data: requirements, error: reqError }, { data: documents, error: docsError }] =
    await Promise.all([
      supabase
        .from("admission_applications")
        .select(APPLICATION_ENRICH_SELECT)
        .eq("institution_id", institutionId)
        .eq("status", "SUBMITTED")
        .order("updated_at", { ascending: false })
        .limit(QUEUE_LIMIT * 2),
      supabase
        .from("admission_document_requirements")
        .select("admission_program_offering_id, document_type_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .eq("requirement_level", "REQUIRED"),
      supabase
        .from("admission_application_documents")
        .select("application_id, document_type_id")
        .eq("institution_id", institutionId)
        .eq("is_current", true),
    ]);
  if (appsError || reqError || docsError) {
    logger.error("Document missing-required queue failed", {
      code: appsError?.code ?? reqError?.code ?? docsError?.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const requiredByOffering = new Map<string, string[]>();
  for (const req of requirements ?? []) {
    const offeringId = req.admission_program_offering_id as string;
    const list = requiredByOffering.get(offeringId) ?? [];
    list.push(req.document_type_id as string);
    requiredByOffering.set(offeringId, list);
  }

  const docsByApp = new Map<string, Set<string>>();
  for (const doc of documents ?? []) {
    const appId = doc.application_id as string;
    const set = docsByApp.get(appId) ?? new Set<string>();
    set.add(doc.document_type_id as string);
    docsByApp.set(appId, set);
  }

  const rows: OperationalQueueRow[] = [];
  for (const row of applications ?? []) {
    const app = mapEnrichedApplication(row as Record<string, unknown>);
    const requiredTypes = requiredByOffering.get(app.offeringId) ?? [];
    if (requiredTypes.length === 0) continue;
    const present = docsByApp.get(app.applicationId) ?? new Set<string>();
    const missing = requiredTypes.filter((typeId) => !present.has(typeId));
    if (missing.length === 0) continue;
    rows.push(
      toDocumentQueueRow(
        app,
        missing.length === 1
          ? "1 required document missing"
          : `${missing.length} required documents missing`,
        app.updatedAt,
      ),
    );
    if (rows.length >= QUEUE_LIMIT) break;
  }
  return sortByUpdatedAtDesc(rows);
}

/**
 * Eligibility operational queues.
 * INFORMATION_REQUIRED maps to DB status PENDING_INFORMATION.
 */
export async function listEligibilityQueue(input: {
  queue: EligibilityQueueBucket;
}): Promise<OperationalQueueRow[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const statusMap: Record<EligibilityQueueBucket, AdmissionEligibilityReviewStatus> = {
    PENDING: "PENDING",
    IN_REVIEW: "IN_REVIEW",
    INFORMATION_REQUIRED: "PENDING_INFORMATION",
  };
  const dbStatus = statusMap[input.queue];

  const { data, error } = await supabase
    .from("admission_eligibility_reviews")
    .select("application_id, status, updated_at")
    .eq("institution_id", institutionId)
    .eq("status", dbStatus)
    .order("updated_at", { ascending: false })
    .limit(QUEUE_LIMIT);
  if (error) {
    logger.error("Eligibility queue list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const apps = await hydrateApplications(
    institutionId,
    (data ?? []).map((row) => row.application_id as string),
  );

  const rows: OperationalQueueRow[] = [];
  for (const row of data ?? []) {
    const app = apps.get(row.application_id as string);
    if (!app) continue;
    const status = row.status as AdmissionEligibilityReviewStatus;
    rows.push(
      toEligibilityQueueRow(
        app,
        ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[status] ?? status,
        (row.updated_at as string) ?? app.updatedAt,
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
}): Promise<OperationalQueueRow[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const nowIso = new Date().toISOString();

  if (input.queue === "NEEDS_SCHEDULING") {
    const [
      { data: eligibleReviews, error: reviewError },
      { data: mappings, error: mapError },
      { data: attempts, error: attemptError },
    ] = await Promise.all([
      supabase
        .from("admission_eligibility_reviews")
        .select("application_id, updated_at")
        .eq("institution_id", institutionId)
        .in("status", ["ELIGIBLE", "CONDITIONALLY_ELIGIBLE"])
        .order("updated_at", { ascending: false })
        .limit(QUEUE_LIMIT * 2),
      supabase
        .from("admission_program_assessments")
        .select("id, admission_program_offering_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .eq("requirement_level", "REQUIRED"),
      supabase
        .from("admission_assessment_attempts")
        .select("application_id, program_assessment_id, attempt_status")
        .eq("institution_id", institutionId)
        .in("attempt_status", ["SCHEDULED", "COMPLETED"]),
    ]);
    if (reviewError || mapError || attemptError) {
      logger.error("Assessment needs-scheduling queue failed", {
        code: reviewError?.code ?? mapError?.code ?? attemptError?.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }

    const eligibleAppIds = (eligibleReviews ?? []).map((r) => r.application_id as string);
    const apps = await hydrateApplications(institutionId, eligibleAppIds);

    const requiredByOffering = new Map<string, string[]>();
    for (const mapping of mappings ?? []) {
      const offeringId = mapping.admission_program_offering_id as string;
      const list = requiredByOffering.get(offeringId) ?? [];
      list.push(mapping.id as string);
      requiredByOffering.set(offeringId, list);
    }

    const covered = new Set<string>();
    for (const attempt of attempts ?? []) {
      covered.add(`${attempt.application_id}:${attempt.program_assessment_id}`);
    }

    const reviewUpdated = new Map(
      (eligibleReviews ?? []).map((r) => [r.application_id as string, r.updated_at as string]),
    );

    const rows: OperationalQueueRow[] = [];
    for (const appId of eligibleAppIds) {
      const app = apps.get(appId);
      if (!app) continue;
      const required = requiredByOffering.get(app.offeringId) ?? [];
      if (required.length === 0) continue;
      const missing = required.filter((mappingId) => !covered.has(`${appId}:${mappingId}`));
      if (missing.length === 0) continue;
      rows.push(
        toAssessmentQueueRow(
          app,
          missing.length === 1
            ? "Needs scheduling"
            : `${missing.length} assessments need scheduling`,
          reviewUpdated.get(appId) ?? app.updatedAt,
        ),
      );
      if (rows.length >= QUEUE_LIMIT) break;
    }
    return sortByUpdatedAtDesc(rows);
  }

  let attemptQuery = supabase
    .from("admission_assessment_attempts")
    .select("application_id, attempt_status, result, scheduled_at, updated_at")
    .eq("institution_id", institutionId)
    .order("updated_at", { ascending: false })
    .limit(QUEUE_LIMIT * 3);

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

  const { data, error } = await attemptQuery;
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
  for (const row of data ?? []) {
    const appId = row.application_id as string;
    if (latestByApp.has(appId)) continue;
    latestByApp.set(appId, {
      attempt_status: row.attempt_status as AdmissionAssessmentAttemptStatus,
      updated_at: row.updated_at as string,
      scheduled_at: (row.scheduled_at as string | null) ?? null,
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
