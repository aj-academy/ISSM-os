import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_MET_MONITORING_BUCKET,
  ADMISSION_MET_MONITORING_MAX_BYTES,
  ADMISSION_MET_MONITORING_SIGNED_URL_TTL_SECONDS,
  buildMonitoringObjectKey,
  deriveMonitoringConsent,
  isMonitoringSnapshotExpired,
  isMonitoringWarningEvent,
  monitoringEventLabel,
  monitoringSnapshotRetentionExpiresAt,
  redactMonitoringDossierForCounsellor,
  resolveAssessmentMonitoringCapabilities,
  resolveMonitoringEvidenceState,
  type AdmissionMonitoringAccessAction,
  type AdmissionMonitoringGrantCapability,
  type AssessmentMonitoringDossier,
  type AssessmentMonitoringSummaryCard,
} from "@/lib/admissions/assessment-monitoring";
import { isCounselorOfficialScore } from "@/lib/admissions/assessment-evaluation";
import { hasModuleAdminFor, isGlobalSuperAdminRole } from "@/types/roles";
import {
  requireAdmissionsApplicationsWriter,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function loadMonitoringGrants(ctx: AdmissionsAccessContext) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_assessment_monitoring_grants")
    .select("capability, allowed")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("staff_user_id", ctx.session.user.id)
    .eq("allowed", true);
  if (error) {
    if (/relation|schema cache|does not exist/i.test(error.message ?? "")) {
      return { hasMonitoringReviewGrant: false, hasSnapshotGrant: false };
    }
    throw new AppError("INTERNAL_ERROR");
  }
  const capabilities = new Set(
    (data ?? [])
      .filter((row) => row.allowed)
      .map((row) => String(row.capability)),
  );
  return {
    hasMonitoringReviewGrant: capabilities.has("monitoring_review"),
    hasSnapshotGrant: capabilities.has("view_snapshots"),
  };
}

export async function resolveCurrentMonitoringCapabilities(ctx: AdmissionsAccessContext) {
  const grants = await loadMonitoringGrants(ctx);
  return resolveAssessmentMonitoringCapabilities({
    canManageApplications: ctx.canManageApplications,
    admissionsRole: ctx.admissionsRole,
    isModuleAdmin:
      isGlobalSuperAdminRole(ctx.session.roles) ||
      hasModuleAdminFor(ctx.session.moduleRoles, "ADMISSIONS"),
    hasMonitoringReviewGrant: grants.hasMonitoringReviewGrant,
    hasSnapshotGrant: grants.hasSnapshotGrant,
  });
}

async function writeAccessAudit(input: {
  institutionId: string;
  attemptId: string;
  snapshotId?: string | null;
  actorUserId: string;
  action: AdmissionMonitoringAccessAction;
}) {
  if (!isServiceRoleConfigured()) return;
  const service = createServiceRoleClient();
  const { error } = await service.from("admission_met_monitoring_access_audit").insert({
    institution_id: input.institutionId,
    attempt_id: input.attemptId,
    snapshot_id: input.snapshotId ?? null,
    actor_user_id: input.actorUserId,
    action: input.action,
  });
  if (error && !/relation|schema cache|does not exist/i.test(error.message ?? "")) {
    logger.warn("Monitoring access audit was not stored", { code: error.code ?? "UNKNOWN" });
  }
}

function mapAttemptOfficial(attempt: {
  status: string;
  score: number | null;
  max_score: number | null;
  result: string | null;
  evaluation_status?: string | null;
  score_verification?: string | null;
}) {
  const result =
    attempt.result === "PASS" || attempt.result === "FAIL" ? attempt.result : null;
  const official = isCounselorOfficialScore({
    status: attempt.status,
    result,
    score_verification: attempt.score_verification ?? null,
  });
  return {
    officialResultVisible: official,
    officialResult: official ? result : null,
    officialScore: official ? attempt.score : null,
    officialMaxScore: official ? attempt.max_score : null,
  };
}

export async function getAssessmentMonitoringDossier(
  attemptId: string,
): Promise<AssessmentMonitoringDossier> {
  requireConfigured();
  if (!UUID_RE.test(attemptId)) {
    throw new AppError("VALIDATION_ERROR", "Attempt was not found.");
  }
  const ctx = await requireAdmissionsApplicationsWriter();
  const capabilities = await resolveCurrentMonitoringCapabilities(ctx);
  if (!capabilities.canViewSummary) {
    throw new AppError("FORBIDDEN", "You do not have permission to view assessment monitoring summaries.");
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: attempt, error } = await supabase
    .from("admission_met_attempts")
    .select(
      "id, institution_id, application_id, applicant_id, status, score, max_score, result, evaluation_status, score_verification, met_test_id",
    )
    .eq("id", attemptId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!attempt) throw new AppError("NOT_FOUND", "Attempt was not found.");

  const [{ data: test }, { data: events, error: eventsError }, snapshotsResult] = await Promise.all([
    supabase
      .from("admission_met_tests")
      .select("id, title, code, camera_required")
      .eq("id", attempt.met_test_id)
      .maybeSingle(),
    supabase
      .from("admission_met_monitoring_events")
      .select("id, event_type, occurred_at")
      .eq("attempt_id", attempt.id)
      .eq("institution_id", ctx.session.user.institution_id)
      .order("occurred_at", { ascending: true }),
    capabilities.canViewSnapshots
      ? supabase
          .from("admission_met_monitoring_snapshots")
          .select("id, captured_at, expires_at, consent_captured, purged_at, content_type, storage_object_key")
          .eq("attempt_id", attempt.id)
          .eq("institution_id", ctx.session.user.institution_id)
          .order("captured_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (eventsError) throw new AppError("INTERNAL_ERROR");
  if (snapshotsResult.error) {
    if (!/relation|schema cache|does not exist/i.test(snapshotsResult.error.message ?? "")) {
      throw new AppError("INTERNAL_ERROR");
    }
  }

  const eventRows = events ?? [];
  const consent = deriveMonitoringConsent({
    cameraRequired: Boolean(test?.camera_required),
    eventTypes: eventRows.map((row) => String(row.event_type)),
  });
  const consentAt =
    consent.atEventType == null
      ? null
      : (eventRows.find((row) => row.event_type === consent.atEventType)?.occurred_at as string | null) ??
        null;

  const rawSnapshots = (snapshotsResult.data ?? []).map((row) => ({
    id: row.id as string,
    capturedAt: row.captured_at as string,
    expiresAt: row.expires_at as string,
    consentCaptured: Boolean(row.consent_captured),
    expired: isMonitoringSnapshotExpired({
      expiresAt: row.expires_at as string,
      purgedAt: (row.purged_at as string | null) ?? null,
    }),
    contentType: String(row.content_type ?? "image/jpeg"),
    storageObjectKey: String(row.storage_object_key ?? ""),
  }));

  const evidenceState = resolveMonitoringEvidenceState({
    canViewSnapshots: capabilities.canViewSnapshots,
    snapshots: rawSnapshots.map((row) => ({
      expiresAt: row.expiresAt,
      purgedAt: row.expired ? row.expiresAt : null,
    })),
  });

  const snapshots = capabilities.canViewSnapshots
    ? rawSnapshots.map((row) => ({
        id: row.id,
        capturedAt: row.capturedAt,
        expiresAt: row.expiresAt,
        consentCaptured: row.consentCaptured,
        expired: row.expired,
        contentType: row.contentType,
        imageUrl: null,
        imageUrlExpiresInSeconds: null,
      }))
    : [];

  const official = mapAttemptOfficial({
    status: attempt.status as string,
    score: attempt.score == null ? null : Number(attempt.score),
    max_score: attempt.max_score == null ? null : Number(attempt.max_score),
    result: (attempt.result as string | null) ?? null,
    evaluation_status: (attempt.evaluation_status as string | null) ?? null,
    score_verification: (attempt.score_verification as string | null) ?? null,
  });

  const dossier: AssessmentMonitoringDossier = {
    attemptId: attempt.id as string,
    applicationId: (attempt.application_id as string | null) ?? null,
    applicantId: (attempt.applicant_id as string | null) ?? null,
    testTitle: (test?.title as string | undefined) ?? "Assessment",
    testCode: (test?.code as string | null | undefined) ?? null,
    attemptStatus: attempt.status as string,
    ...official,
    evaluationStatus: (attempt.evaluation_status as string | null) ?? null,
    cameraRequired: Boolean(test?.camera_required),
    consentStatus: consent.status,
    consentAt,
    eventCount: eventRows.length,
    warningCount: eventRows.filter((row) => isMonitoringWarningEvent(String(row.event_type))).length,
    events: capabilities.canReviewEvidence
      ? eventRows.map((row) => ({
          id: row.id as string,
          eventType: String(row.event_type),
          occurredAt: row.occurred_at as string,
          label: monitoringEventLabel(String(row.event_type)),
        }))
      : [],
    evidenceState,
    evidenceExpiresAt:
      evidenceState === "AVAILABLE" || evidenceState === "EXPIRED"
        ? rawSnapshots.reduce<string | null>((latest, row) => {
            if (!latest || row.expiresAt > latest) return row.expiresAt;
            return latest;
          }, null)
        : null,
    snapshots,
    capabilities,
  };

  await writeAccessAudit({
    institutionId: ctx.session.user.institution_id,
    attemptId: attempt.id as string,
    actorUserId: ctx.session.user.id,
    action: capabilities.canReviewEvidence ? "VIEW_TIMELINE" : "VIEW_SUMMARY",
  });

  return redactMonitoringDossierForCounsellor(dossier);
}

export async function getSecureMonitoringSnapshotUrl(snapshotId: string) {
  requireConfigured();
  if (!UUID_RE.test(snapshotId)) {
    throw new AppError("NOT_FOUND", "Snapshot was not found.");
  }
  const ctx = await requireAdmissionsApplicationsWriter();
  const capabilities = await resolveCurrentMonitoringCapabilities(ctx);
  if (!capabilities.canViewSnapshots) {
    throw new AppError("FORBIDDEN", "You do not have permission to view assessment monitoring snapshots.");
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: snapshot, error } = await supabase
    .from("admission_met_monitoring_snapshots")
    .select("id, attempt_id, storage_bucket, storage_object_key, expires_at, purged_at, content_type")
    .eq("id", snapshotId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!snapshot) throw new AppError("NOT_FOUND", "Snapshot was not found.");
  if (
    isMonitoringSnapshotExpired({
      expiresAt: snapshot.expires_at as string,
      purgedAt: (snapshot.purged_at as string | null) ?? null,
    })
  ) {
    throw new AppError("NOT_FOUND", "Evidence Expired. Monitoring logs are still available.");
  }

  const { data: signed, error: signError } = await supabase.storage
    .from(String(snapshot.storage_bucket || ADMISSION_MET_MONITORING_BUCKET))
    .createSignedUrl(String(snapshot.storage_object_key), ADMISSION_MET_MONITORING_SIGNED_URL_TTL_SECONDS);
  if (signError || !signed?.signedUrl) {
    logger.error("Monitoring snapshot signed URL failed", { code: signError?.message });
    throw new AppError("INTERNAL_ERROR", "Unable to create a secure image link.");
  }

  await writeAccessAudit({
    institutionId: ctx.session.user.institution_id,
    attemptId: snapshot.attempt_id as string,
    snapshotId: snapshot.id as string,
    actorUserId: ctx.session.user.id,
    action: "VIEW_SNAPSHOT",
  });

  return {
    url: signed.signedUrl,
    expiresInSeconds: ADMISSION_MET_MONITORING_SIGNED_URL_TTL_SECONDS,
    contentType: String(snapshot.content_type ?? "image/jpeg"),
  };
}

export async function listApplicantMonitoringSummaries(
  applicantId: string,
): Promise<AssessmentMonitoringSummaryCard[]> {
  requireConfigured();
  if (!UUID_RE.test(applicantId)) return [];
  const ctx = await requireAdmissionsApplicationsWriter();
  const capabilities = await resolveCurrentMonitoringCapabilities(ctx);
  if (!capabilities.canViewSummary) return [];

  const supabase = await createAuthenticatedServerClient();
  const { data: attempts, error } = await supabase
    .from("admission_met_attempts")
    .select(
      "id, application_id, status, score, max_score, result, evaluation_status, score_verification, met_test_id",
    )
    .eq("applicant_id", applicantId)
    .eq("institution_id", ctx.session.user.institution_id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!attempts?.length) return [];

  const applicationIds = [...new Set(attempts.map((row) => row.application_id).filter(Boolean))];
  const testIds = [...new Set(attempts.map((row) => row.met_test_id))];
  const [{ data: applications }, { data: tests }, { data: eventRows }] = await Promise.all([
    applicationIds.length
      ? supabase
          .from("admission_applications")
          .select("id, application_number")
          .in("id", applicationIds as string[])
      : Promise.resolve({ data: [] }),
    supabase.from("admission_met_tests").select("id, title, camera_required").in("id", testIds),
    supabase
      .from("admission_met_monitoring_events")
      .select("attempt_id, event_type")
      .in(
        "attempt_id",
        attempts.map((row) => row.id),
      ),
  ]);

  const applicationMap = new Map(
    (applications ?? []).map((row) => [row.id as string, row.application_number as string]),
  );
  const testMap = new Map(
    (tests ?? []).map((row) => [
      row.id as string,
      { title: row.title as string, cameraRequired: Boolean(row.camera_required) },
    ]),
  );
  const eventsByAttempt = new Map<string, string[]>();
  for (const row of eventRows ?? []) {
    const list = eventsByAttempt.get(row.attempt_id as string) ?? [];
    list.push(String(row.event_type));
    eventsByAttempt.set(row.attempt_id as string, list);
  }

  return attempts.map((attempt) => {
    const eventTypes = eventsByAttempt.get(attempt.id as string) ?? [];
    const test = testMap.get(attempt.met_test_id as string);
    const consent = deriveMonitoringConsent({
      cameraRequired: Boolean(test?.cameraRequired),
      eventTypes,
    });
    const official = mapAttemptOfficial({
      status: attempt.status as string,
      score: attempt.score == null ? null : Number(attempt.score),
      max_score: attempt.max_score == null ? null : Number(attempt.max_score),
      result: (attempt.result as string | null) ?? null,
      evaluation_status: (attempt.evaluation_status as string | null) ?? null,
      score_verification: (attempt.score_verification as string | null) ?? null,
    });
    return {
      attemptId: attempt.id as string,
      applicationId: (attempt.application_id as string | null) ?? null,
      applicationNumber: attempt.application_id
        ? (applicationMap.get(attempt.application_id as string) ?? null)
        : null,
      testTitle: test?.title ?? "Assessment",
      attemptStatus: attempt.status as string,
      officialResultVisible: official.officialResultVisible,
      officialResult: official.officialResult,
      eventCount: eventTypes.length,
      warningCount: eventTypes.filter((type) => isMonitoringWarningEvent(type)).length,
      consentStatus: consent.status,
      evidenceState: capabilities.canViewSnapshots ? "NONE" : "HIDDEN",
    };
  });
}

export async function listTestAttemptMonitoringSummaries(testId: string) {
  requireConfigured();
  if (!UUID_RE.test(testId)) return [];
  const ctx = await requireAdmissionsApplicationsWriter();
  const capabilities = await resolveCurrentMonitoringCapabilities(ctx);
  if (!capabilities.canReviewEvidence && !capabilities.canViewSummary) return [];

  const supabase = await createAuthenticatedServerClient();
  const { data: attempts, error } = await supabase
    .from("admission_met_attempts")
    .select("id, application_id, status, score, max_score, result, evaluation_status, score_verification")
    .eq("met_test_id", testId)
    .eq("institution_id", ctx.session.user.institution_id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (attempts ?? []).map((attempt) => {
    const official = mapAttemptOfficial({
      status: attempt.status as string,
      score: attempt.score == null ? null : Number(attempt.score),
      max_score: attempt.max_score == null ? null : Number(attempt.max_score),
      result: (attempt.result as string | null) ?? null,
      evaluation_status: (attempt.evaluation_status as string | null) ?? null,
      score_verification: (attempt.score_verification as string | null) ?? null,
    });
    return {
      attemptId: attempt.id as string,
      applicationId: (attempt.application_id as string | null) ?? null,
      attemptStatus: attempt.status as string,
      ...official,
      canReviewEvidence: capabilities.canReviewEvidence,
    };
  });
}

/**
 * Token-authenticated still upload for native camera-required attempts.
 * Uses service role for Storage write after the attempt token is verified.
 */
async function recordSnapshotMonitoringEvent(input: {
  service: ReturnType<typeof createServiceRoleClient>;
  institutionId: string;
  attemptId: string;
  eventType: "SNAPSHOT_CAPTURED" | "SNAPSHOT_UPLOAD_FAILED";
}) {
  const { error } = await input.service.from("admission_met_monitoring_events").insert({
    institution_id: input.institutionId,
    attempt_id: input.attemptId,
    event_type: input.eventType,
  });
  if (error && !/relation|schema cache|does not exist|check constraint/i.test(error.message ?? "")) {
    logger.warn("Monitoring snapshot event was not stored", { code: error.code ?? "UNKNOWN" });
  }
}

export async function storeMetMonitoringSnapshotFromToken(input: {
  rawToken: string;
  imageBase64: string;
  contentType?: string;
  consentCaptured?: boolean;
}) {
  requireConfigured();
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Monitoring storage is not configured.");
  }
  const contentType = input.contentType === "image/png"
    ? "image/png"
    : input.contentType === "image/webp"
      ? "image/webp"
      : "image/jpeg";
  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const base64 = input.imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, "");
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length || bytes.length > ADMISSION_MET_MONITORING_MAX_BYTES) {
    throw new AppError("VALIDATION_ERROR", "The monitoring image is too large.");
  }

  const tokenHash = createHash("sha256").update(input.rawToken).digest("hex");
  const service = createServiceRoleClient();
  const { data: attempt, error } = await service
    .from("admission_met_attempts")
    .select("id, institution_id, status, met_test_id")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!attempt) throw new AppError("NOT_FOUND", "Attempt was not found.");
  if (attempt.status !== "IN_PROGRESS" && attempt.status !== "SCHEDULED") {
    throw new AppError("VALIDATION_ERROR", "This attempt cannot accept monitoring images.");
  }
  const { data: test } = await service
    .from("admission_met_tests")
    .select("camera_required, delivery_mode")
    .eq("id", attempt.met_test_id)
    .maybeSingle();
  if (!test?.camera_required || test.delivery_mode === "HTML") {
    throw new AppError("VALIDATION_ERROR", "Camera evidence is not enabled for this assessment.");
  }

  const snapshotId = randomUUID();
  const capturedAt = new Date();
  const expiresAt = monitoringSnapshotRetentionExpiresAt(capturedAt);
  const objectKey = buildMonitoringObjectKey({
    institutionId: attempt.institution_id as string,
    attemptId: attempt.id as string,
    snapshotId,
    extension,
  });

  const uploaded = await service.storage.from(ADMISSION_MET_MONITORING_BUCKET).upload(objectKey, bytes, {
    contentType,
    upsert: false,
  });
  if (uploaded.error) {
    await recordSnapshotMonitoringEvent({
      service,
      institutionId: attempt.institution_id as string,
      attemptId: attempt.id as string,
      eventType: "SNAPSHOT_UPLOAD_FAILED",
    });
    logger.warn("Monitoring snapshot upload failed", { code: uploaded.error.message });
    throw new AppError("INTERNAL_ERROR", "Unable to store the monitoring image.");
  }

  const { error: insertError } = await service.from("admission_met_monitoring_snapshots").insert({
    id: snapshotId,
    institution_id: attempt.institution_id,
    attempt_id: attempt.id,
    storage_bucket: ADMISSION_MET_MONITORING_BUCKET,
    storage_object_key: objectKey,
    content_type: contentType,
    byte_size: bytes.length,
    captured_at: capturedAt.toISOString(),
    expires_at: expiresAt.toISOString(),
    consent_captured: input.consentCaptured === true,
  });
  if (insertError) {
    await service.storage.from(ADMISSION_MET_MONITORING_BUCKET).remove([objectKey]).catch(() => undefined);
    await recordSnapshotMonitoringEvent({
      service,
      institutionId: attempt.institution_id as string,
      attemptId: attempt.id as string,
      eventType: "SNAPSHOT_UPLOAD_FAILED",
    });
    if (/relation|schema cache|does not exist/i.test(insertError.message ?? "")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Monitoring evidence is not available yet. Contact your administrator.",
      );
    }
    throw new AppError("INTERNAL_ERROR");
  }
  await recordSnapshotMonitoringEvent({
    service,
    institutionId: attempt.institution_id as string,
    attemptId: attempt.id as string,
    eventType: "SNAPSHOT_CAPTURED",
  });
  return { snapshotId, expiresAt: expiresAt.toISOString() };
}

export async function applyAssessmentMonitoringGrant(input: {
  staffUserId: string;
  capability: AdmissionMonitoringGrantCapability;
  allowed: boolean;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  if (
    !isGlobalSuperAdminRole(ctx.session.roles) &&
    !hasModuleAdminFor(ctx.session.moduleRoles, "ADMISSIONS") &&
    ctx.admissionsRole !== "ADMISSIONS_ADMIN"
  ) {
    throw new AppError("FORBIDDEN", "Only an Admissions Admin can manage monitoring grants.");
  }
  if (input.staffUserId === ctx.session.user.id) {
    throw new AppError("FORBIDDEN", "You cannot change your own monitoring grants.");
  }
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR");
  }
  const service = createServiceRoleClient();
  const { error } = await service.from("admission_assessment_monitoring_grants").upsert(
    {
      institution_id: ctx.session.user.institution_id,
      staff_user_id: input.staffUserId,
      capability: input.capability,
      allowed: input.allowed,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "institution_id,staff_user_id,capability" },
  );
  if (error) throw new AppError("INTERNAL_ERROR");
  return { ok: true as const };
}
