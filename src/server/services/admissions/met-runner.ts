import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { resolveAppUrl } from "@/lib/env/app-url";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  canonicalizeMetAnswer,
  redactApplicantAssessmentResult,
  seededShuffle,
  type MetAttemptStaffDetail,
  type MetAttemptStaffRow,
  type MetCreateAttemptResult,
  type MetPublicView,
  type MetPublishedTestOption,
  type MetResolveResult,
  type MetResultSummary,
  type MetRunnerQuestion,
  type MetRunnerSession,
  type MetSendEmailStatus,
} from "@/lib/admissions/met-runner";
import { requireAdmissionsApplicationsWriter } from "@/server/authz/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { htmlSubmissionPreview } from "@/lib/admissions/assessment-evaluation";
import { buildHtmlAssessmentDocument, parseHtmlExamSubmission } from "@/lib/admissions/html-assessment";
import {
  isTabSwitchIncidentEvent,
  MET_TAB_SWITCH_DEDUP_WINDOW_SECONDS,
  type MetIncidentResult,
} from "@/lib/admissions/met-incidents";
import { requireAdmissionsAssessmentEvaluator } from "@/server/authz/admissions";
import { createManualJob, queueAssessmentSubmittedEmail } from "@/server/services/admissions/communications/jobs";
import { resolveDefaultTemplateId } from "@/server/services/admissions/communications/default-templates";
import { consumeAdmissionApiRateLimit } from "@/server/services/admissions/rate-limit";
import type { RoleCode } from "@/types/roles";

export type {
  MetAttemptStaffDetail,
  MetAttemptStaffRow,
  MetCreateAttemptResult,
  MetPublicView,
  MetPublishedTestOption,
  MetResolveResult,
  MetResultSummary,
  MetRunnerQuestion,
  MetRunnerSession,
} from "@/lib/admissions/met-runner";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVALID_LINK = "This test link is not valid.";
const TOKEN_DEFAULT_DAYS = 14;
const SUBMIT_GRACE_MS = 15_000;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function hashToken(rawToken: string) {
  return createHash("sha256").update(rawToken).digest("hex");
}

function mintRawToken() {
  return randomBytes(32).toString("base64url");
}

function tokenHashOrThrow(rawToken: string) {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (token.length < 20 || token.length > 200 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new AppError("NOT_FOUND", INVALID_LINK);
  }
  return hashToken(token);
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function parseOptionalDate(value: string | null | undefined, field: string): string | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError("VALIDATION_ERROR", `${field} is not a valid date.`, {
      fieldErrors: { [field]: "Enter a valid date and time." },
    });
  }
  return date.toISOString();
}

// ---------------------------------------------------------------------------
// Staff: create attempt + invite
// ---------------------------------------------------------------------------

export type CreateMetAttemptInput = {
  applicationId: string;
  metTestId: string;
  availableFrom?: string | null;
  availableUntil?: string | null;
  templateId?: string | null;
  sendNow: boolean;
  /**
   * When an active SCHEDULED/IN_PROGRESS attempt exists, cancel it first
   * (Cancel & Replace) instead of failing with CONFLICT.
   */
  cancelActiveFirst?: boolean;
  /** Required when creating beyond the test's configured attempts_allowed. */
  retestReason?: string | null;
};

export type RescheduleMetAttemptInput = {
  attemptId: string;
  availableFrom?: string | null;
  availableUntil?: string | null;
  reason?: string | null;
};

function assertRetestReason(reason: string | null | undefined) {
  const trimmed = String(reason ?? "").trim();
  if (trimmed.length < 10 || trimmed.length > 1000) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A retest or attempt-cap override needs a reason between 10 and 1000 characters.",
      { fieldErrors: { retestReason: "Enter 10–1000 characters." } },
    );
  }
  return trimmed;
}

async function resolveMetInvitationTemplateId(
  institutionId: string,
  preferredTemplateId: string | null | undefined,
): Promise<string | null> {
  if (preferredTemplateId) return preferredTemplateId;
  const byCode = await resolveDefaultTemplateId(institutionId, "MET_INVITATION");
  if (byCode) return byCode;
  const service = createServiceRoleClient();
  const { data } = await service
    .from("admission_communication_templates")
    .select("id, name, updated_at")
    .eq("institution_id", institutionId)
    .eq("channel", "EMAIL")
    .eq("active", true)
    .order("updated_at", { ascending: false })
    .limit(50);
  const match = (data ?? []).find((row) =>
    /\bMET\b|assessment|entrance\s+test/i.test(String(row.name ?? "")),
  );
  return (match?.id as string | undefined) ?? null;
}

/**
 * Creates a SCHEDULED MET attempt with a one-time secret link.
 * The raw token is returned once inside `metUrl`; only its SHA-256 hash is stored.
 *
 * NOTE: the communications engine has no template variable that can carry the
 * link (and the raw token is intentionally not persisted), so a queued email
 * embeds `assessment_url` via job `variable_overrides` when sendNow is true.
 */
export async function createMetAttemptAndInvite(
  input: CreateMetAttemptInput,
): Promise<MetCreateAttemptResult> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  if (!UUID_RE.test(input.applicationId ?? "") || !UUID_RE.test(input.metTestId ?? "")) {
    throw new AppError("VALIDATION_ERROR", "Select an application and a MET test.");
  }

  const { data: application, error: appError } = await supabase
    .from("admission_applications")
    .select("id, applicant_id, status")
    .eq("id", input.applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (appError) throw new AppError("INTERNAL_ERROR");
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
  if (application.status === "CANCELLED") {
    throw new AppError("CONFLICT", "Cancelled applications cannot receive a MET.");
  }
  if (application.status === "DRAFT") {
    throw new AppError("CONFLICT", "Submit the application before sending a MET.");
  }

  const { data: test, error: testError } = await supabase
    .from("admission_met_tests")
    .select(
      "id, code, title, status, duration_minutes, attempts_allowed, available_from, available_until, delivery_mode" as "id, code, title, status, duration_minutes, attempts_allowed, available_from, available_until",
    )
    .eq("id", input.metTestId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (testError) throw new AppError("INTERNAL_ERROR");
  if (!test) throw new AppError("NOT_FOUND", "MET test was not found.");
  if (test.status !== "PUBLISHED") {
    throw new AppError("CONFLICT", "Only published MET tests can be sent.");
  }

  const { count: questionCount, error: countError } = await supabase
    .from("admission_met_questions")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("test_id", test.id);
  if (countError) throw new AppError("INTERNAL_ERROR");
  if ((test as { delivery_mode?: string }).delivery_mode !== "HTML" && !questionCount) {
    throw new AppError("CONFLICT", "This MET test has no questions.");
  }

  // Effective availability window = requested window ∩ test window.
  const now = Date.now();
  const requestedFrom = parseOptionalDate(input.availableFrom, "availableFrom");
  const requestedUntil = parseOptionalDate(input.availableUntil, "availableUntil");
  const testFrom = (test.available_from as string | null) ?? null;
  const testUntil = (test.available_until as string | null) ?? null;
  const pickLater = (a: string | null, b: string | null) =>
    a && b ? (new Date(a) > new Date(b) ? a : b) : (a ?? b);
  const pickEarlier = (a: string | null, b: string | null) =>
    a && b ? (new Date(a) < new Date(b) ? a : b) : (a ?? b);
  const availableFrom = pickLater(requestedFrom, testFrom);
  const availableUntil = pickEarlier(requestedUntil, testUntil);

  if (availableUntil && new Date(availableUntil).getTime() <= now) {
    throw new AppError("VALIDATION_ERROR", "The availability window has already ended.", {
      fieldErrors: { availableUntil: "Must be in the future." },
    });
  }
  if (availableFrom && availableUntil && new Date(availableFrom) >= new Date(availableUntil)) {
    throw new AppError("VALIDATION_ERROR", "Available from must be before available until.", {
      fieldErrors: { availableUntil: "Must be after available from." },
    });
  }

  const { data: existing, error: existingError } = await supabase
    .from("admission_met_attempts")
    .select("id, status, attempt_number")
    .eq("institution_id", institutionId)
    .eq("application_id", input.applicationId)
    .eq("met_test_id", input.metTestId);
  if (existingError) throw new AppError("INTERNAL_ERROR");
  const rows = existing ?? [];
  const activeRows = rows.filter(
    (row) => row.status === "SCHEDULED" || row.status === "IN_PROGRESS",
  );
  let cancelledActiveIds: string[] = [];
  if (activeRows.length > 0) {
    if (!input.cancelActiveFirst) {
      throw new AppError(
        "CONFLICT",
        "An active MET attempt already exists for this application. Reschedule it, or Cancel & Replace to create a new attempt.",
      );
    }
    const activeIds = activeRows.map((row) => String(row.id));
    const { data: cancelled, error: cancelError } = await supabase
      .from("admission_met_attempts")
      .update({ status: "CANCELLED" })
      .eq("institution_id", institutionId)
      .eq("application_id", input.applicationId)
      .eq("met_test_id", input.metTestId)
      .in("status", ["SCHEDULED", "IN_PROGRESS"])
      .in("id", activeIds)
      .select("id");
    if (cancelError) throw new AppError("INTERNAL_ERROR");
    cancelledActiveIds = (cancelled ?? []).map((row) => String(row.id));
    if (cancelledActiveIds.length === 0) {
      throw new AppError(
        "CONFLICT",
        "An active MET attempt already exists for this application. Cancel it before sending a new one.",
      );
    }
    for (const cancelledId of cancelledActiveIds) {
      await writeAuditLog({
        institutionId,
        actorUserId: ctx.session.user.id,
        actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
        action: "MET_ATTEMPT_CANCELLED",
        entityType: "ADMISSION_MET_ATTEMPT",
        entityId: cancelledId,
        after: {
          status: "CANCELLED",
          reason: "Replaced by new attempt",
          replaced_for_application_id: input.applicationId,
        },
      });
    }
  }

  const remainingRows = rows.map((row) =>
    cancelledActiveIds.includes(String(row.id)) ? { ...row, status: "CANCELLED" } : row,
  );
  const used = remainingRows.filter((row) => row.status !== "CANCELLED").length;
  const attemptsAllowed = Number(test.attempts_allowed ?? 1);
  let retestReason: string | null = null;
  if (used >= attemptsAllowed) {
    retestReason = assertRetestReason(input.retestReason);
  } else if (String(input.retestReason ?? "").trim()) {
    retestReason = assertRetestReason(input.retestReason);
  }
  const attemptNumber =
    remainingRows.reduce((max, row) => Math.max(max, Number(row.attempt_number)), 0) + 1;
  if (attemptNumber > 100) {
    throw new AppError("CONFLICT", "The maximum number of MET attempts has been reached.");
  }

  const tokenExpiresAt = availableUntil
    ? availableUntil
    : new Date(
        now + TOKEN_DEFAULT_DAYS * 86_400_000 + Number(test.duration_minutes) * 60_000,
      ).toISOString();

  const rawToken = mintRawToken();
  const baseInsertPayload = {
    institution_id: institutionId,
    met_test_id: input.metTestId,
    application_id: input.applicationId,
    applicant_id: application.applicant_id,
    attempt_number: attemptNumber,
    status: "SCHEDULED",
    token_hash: hashToken(rawToken),
    token_expires_at: tokenExpiresAt,
    available_from: availableFrom,
    available_until: availableUntil,
    created_by: ctx.session.user.id,
  };
  let { data: attempt, error: insertError } = await supabase
    .from("admission_met_attempts")
    .insert({
      ...baseInsertPayload,
      ...(retestReason
        ? { retest_reason: retestReason, retest_authorized_by: ctx.session.user.id }
        : {}),
    })
    .select("id")
    .single();
  if (insertError && retestReason && /column|schema cache/i.test(insertError.message ?? "")) {
    const fallback = await supabase
      .from("admission_met_attempts")
      .insert(baseInsertPayload)
      .select("id")
      .single();
    attempt = fallback.data;
    insertError = fallback.error;
  }
  if (insertError || !attempt) {
    if (insertError?.code === "23505") {
      throw new AppError("CONFLICT", "A MET attempt was just created. Refresh and try again.");
    }
    logger.error("MET attempt create failed", { code: insertError?.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to create the MET attempt.");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "MET_ATTEMPT_CREATED",
    entityType: "ADMISSION_MET_ATTEMPT",
    entityId: attempt.id as string,
    before: null,
    after: {
      application_id: input.applicationId,
      met_test_id: input.metTestId,
      attempt_number: attemptNumber,
      available_from: availableFrom,
      available_until: availableUntil,
      send_now: input.sendNow,
      cancel_active_first: Boolean(input.cancelActiveFirst),
      cancelled_active_ids: cancelledActiveIds,
      attempts_allowed: attemptsAllowed,
      attempt_cap_override: used >= attemptsAllowed,
      retest_reason: retestReason,
    },
  });

  let email: { status: MetSendEmailStatus; message: string } = {
    status: "NOT_REQUESTED",
    message: "No email requested. Copy the link and share it with the applicant.",
  };
  if (input.sendNow) {
    const templateId = await resolveMetInvitationTemplateId(institutionId, input.templateId);
    if (!templateId) {
      email = {
        status: "NO_TEMPLATE",
        message:
          "No active EMAIL template found for MET invitations. Share the link manually or configure a template.",
      };
    } else {
      try {
        const metUrl = `${resolveAppUrl()}/met/${rawToken}`;
        await createManualJob({
          templateId,
          channel: "EMAIL",
          recipientType: "APPLICANT",
          applicationId: input.applicationId,
          idempotencyKey: `met-invitation:${attempt.id}`,
          variableOverrides: {
            assessment_url: metUrl,
          },
        });
        email = {
          status: "QUEUED",
          message: "MET invitation email queued with the secure test link.",
        };
      } catch (error) {
        logger.warn("MET invitation email not queued", {
          code: error instanceof AppError ? error.code : "UNKNOWN",
        });
        email = {
          status: "FAILED",
          message:
            "Email could not be queued (check template, applicant email and Lead Ops permission). Share the link manually.",
        };
      }
    }
  }

  return {
    attemptId: attempt.id as string,
    attemptNumber,
    metUrl: `${resolveAppUrl()}/met/${rawToken}`,
    tokenExpiresAt,
    availableFrom,
    availableUntil,
    email,
  };
}

function mapStaffAttempt(
  row: Record<string, unknown>,
  test: { code: string | null; title: string | null; pass_mark?: number | null } | undefined,
): MetAttemptStaffRow {
  return {
    id: row.id as string,
    met_test_id: row.met_test_id as string,
    test_code: test?.code ?? null,
    test_title: test?.title ?? null,
    attempt_number: Number(row.attempt_number),
    status: row.status as MetAttemptStaffRow["status"],
    token_expires_at: row.token_expires_at as string,
    available_from: (row.available_from as string | null) ?? null,
    available_until: (row.available_until as string | null) ?? null,
    started_at: (row.started_at as string | null) ?? null,
    deadline_at: (row.deadline_at as string | null) ?? null,
    submitted_at: (row.submitted_at as string | null) ?? null,
    score: toNumber(row.score),
    max_score: toNumber(row.max_score),
    percentage: toNumber(row.percentage),
    result: (row.result as "PASS" | "FAIL" | null) ?? null,
    score_verification:
      (row.score_verification as MetAttemptStaffRow["score_verification"]) ??
      (row.status === "PENDING_REVIEW" ? "PENDING_REVIEW" : "SERVER"),
    client_reported_score: toNumber(row.client_reported_score),
    monitoring_events: Number(row.monitoring_events ?? 0),
    auto_submitted: Boolean(row.auto_submitted),
    created_at: row.created_at as string,
    pass_mark: test?.pass_mark == null ? null : Number(test.pass_mark),
    application_id: (row.application_id as string | null) ?? null,
    client_reported_max: toNumber(row.client_reported_max),
    evaluation_status:
      row.evaluation_status === "DRAFT" || row.evaluation_status === "FINAL"
        ? row.evaluation_status
        : "NONE",
    evaluator_remarks: typeof row.evaluator_remarks === "string" ? row.evaluator_remarks : null,
    draft_score: toNumber(row.draft_score),
    draft_max_score: toNumber(row.draft_max_score),
  };
}

// token_hash is deliberately never selected for staff views.
const STAFF_ATTEMPT_COLUMNS =
  "id, application_id, met_test_id, attempt_number, status, token_expires_at, available_from, available_until, started_at, deadline_at, submitted_at, score, max_score, percentage, result, auto_submitted, created_at, score_verification, client_reported_score, client_reported_max, evaluation_status, evaluator_remarks, draft_score, draft_max_score";

const STAFF_ATTEMPT_COLUMNS_BASE =
  "id, application_id, met_test_id, attempt_number, status, token_expires_at, available_from, available_until, started_at, deadline_at, submitted_at, score, max_score, percentage, result, auto_submitted, created_at";

async function loadTestLabels(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  testIds: string[],
) {
  const map = new Map<string, { code: string | null; title: string | null; pass_mark: number | null }>();
  if (testIds.length === 0) return map;
  const { data, error } = await supabase
    .from("admission_met_tests")
    .select("id, code, title, pass_mark")
    .eq("institution_id", institutionId)
    .in("id", testIds);
  if (error) throw new AppError("INTERNAL_ERROR");
  for (const row of data ?? []) {
    map.set(row.id as string, {
      code: (row.code as string | null) ?? null,
      title: (row.title as string | null) ?? null,
      pass_mark: row.pass_mark == null ? null : Number(row.pass_mark),
    });
  }
  return map;
}

async function loadMonitoringCounts(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  attemptIds: string[],
) {
  const counts = new Map<string, number>();
  if (attemptIds.length === 0) return counts;
  const { data, error } = await supabase
    .from("admission_met_monitoring_events")
    .select("attempt_id")
    .eq("institution_id", institutionId)
    .in("attempt_id", attemptIds);
  if (error) return counts;
  for (const row of data ?? []) {
    const id = row.attempt_id as string;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export async function listMetAttemptsForApplication(
  applicationId: string,
): Promise<MetAttemptStaffRow[]> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  if (!UUID_RE.test(applicationId ?? "")) return [];
  const supabase = await createAuthenticatedServerClient();
  const extended = await supabase
    .from("admission_met_attempts")
    .select(STAFF_ATTEMPT_COLUMNS as "id, met_test_id, attempt_number, status, created_at")
    .eq("institution_id", institutionId)
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false });
  const result =
    extended.error && /column|schema cache/i.test(extended.error.message ?? "")
      ? await supabase
          .from("admission_met_attempts")
          .select(STAFF_ATTEMPT_COLUMNS_BASE)
          .eq("institution_id", institutionId)
          .eq("application_id", applicationId)
          .order("created_at", { ascending: false })
      : extended;
  if (result.error) throw new AppError("INTERNAL_ERROR");
  const rows = (result.data ?? []) as unknown as Record<string, unknown>[];
  const labels = await loadTestLabels(
    supabase,
    institutionId,
    Array.from(new Set(rows.map((r) => r.met_test_id as string))),
  );
  const attempts = rows.map((row) => mapStaffAttempt(row, labels.get(row.met_test_id as string)));
  const counts = await loadMonitoringCounts(
    supabase,
    institutionId,
    attempts.map((attempt) => attempt.id),
  );
  return attempts.map((attempt) => ({
    ...attempt,
    monitoring_events: counts.get(attempt.id) ?? attempt.monitoring_events,
  }));
}

export async function getMetAttemptForStaff(attemptId: string): Promise<MetAttemptStaffDetail> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  if (!UUID_RE.test(attemptId ?? "")) throw new AppError("NOT_FOUND", "MET attempt was not found.");
  const supabase = await createAuthenticatedServerClient();

  const extended = await supabase
    .from("admission_met_attempts")
    .select(
      `${STAFF_ATTEMPT_COLUMNS}, submission_payload` as "id, met_test_id, attempt_number, status, created_at",
    )
    .eq("id", attemptId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  const result =
    extended.error && /column|schema cache/i.test(extended.error.message ?? "")
      ? await supabase
          .from("admission_met_attempts")
          .select(STAFF_ATTEMPT_COLUMNS_BASE)
          .eq("id", attemptId)
          .eq("institution_id", institutionId)
          .maybeSingle()
      : extended;
  if (result.error) throw new AppError("INTERNAL_ERROR");
  if (!result.data) throw new AppError("NOT_FOUND", "MET attempt was not found.");

  const attemptRow = result.data as unknown as Record<string, unknown>;
  const labels = await loadTestLabels(supabase, institutionId, [attemptRow.met_test_id as string]);
  const testId = attemptRow.met_test_id as string;

  const questionSelect = await supabase
    .from("admission_met_questions")
    .select("id, question_type, prompt, marks, correct_answer, difficulty, is_required, sort_order, created_at")
    .eq("institution_id", institutionId)
    .eq("test_id", testId)
    .order("sort_order")
    .order("created_at");
  const questionsResult =
    questionSelect.error && /column|schema cache/i.test(questionSelect.error.message ?? "")
      ? await supabase
          .from("admission_met_questions")
          .select("id, question_type, prompt, marks, correct_answer, difficulty, sort_order, created_at")
          .eq("institution_id", institutionId)
          .eq("test_id", testId)
          .order("sort_order")
          .order("created_at")
      : questionSelect;
  const answerSelect = await supabase
    .from("admission_met_attempt_answers")
    .select("question_id, answer, marks_awarded, is_correct, proposed_marks, evaluator_note")
    .eq("institution_id", institutionId)
    .eq("attempt_id", attemptId);
  const answersResult =
    answerSelect.error && /column|schema cache/i.test(answerSelect.error.message ?? "")
      ? await supabase
          .from("admission_met_attempt_answers")
          .select("question_id, answer, marks_awarded, is_correct")
          .eq("institution_id", institutionId)
          .eq("attempt_id", attemptId)
      : answerSelect;
  if (questionsResult.error || answersResult.error) throw new AppError("INTERNAL_ERROR");

  const modeResult = await supabase
    .from("admission_met_tests")
    .select("delivery_mode" as "id")
    .eq("institution_id", institutionId)
    .eq("id", testId)
    .maybeSingle();
  const deliveryMode =
    !modeResult.error && (modeResult.data as { delivery_mode?: string } | null)?.delivery_mode === "HTML"
      ? "HTML"
      : "NATIVE";

  const byQuestion = new Map<string, Record<string, unknown>>();
  for (const answer of (answersResult.data ?? []) as unknown as Record<string, unknown>[]) {
    byQuestion.set(answer.question_id as string, answer);
  }
  const counts = await loadMonitoringCounts(supabase, institutionId, [attemptId]);
  const mapped = mapStaffAttempt(attemptRow, labels.get(testId));

  return {
    ...mapped,
    monitoring_events: counts.get(attemptId) ?? mapped.monitoring_events,
    delivery_mode: deliveryMode,
    submission_preview: htmlSubmissionPreview(attemptRow.submission_payload),
    answers: ((questionsResult.data ?? []) as unknown as Record<string, unknown>[]).map((question) => {
      const answer = byQuestion.get(question.id as string);
      return {
        question_id: question.id as string,
        prompt: question.prompt as string,
        question_type: question.question_type as string,
        marks: Number(question.marks ?? 0),
        answer: Array.isArray(answer?.answer) ? (answer.answer as unknown[]) : [],
        correct_answer: Array.isArray(question.correct_answer)
          ? (question.correct_answer as unknown[])
          : [],
        marks_awarded: toNumber(answer?.marks_awarded),
        is_correct: typeof answer?.is_correct === "boolean" ? answer.is_correct : null,
        difficulty: (question.difficulty as string | null) ?? null,
        is_required: question.is_required !== false,
        proposed_marks: toNumber(answer?.proposed_marks),
        evaluator_note: typeof answer?.evaluator_note === "string" ? answer.evaluator_note : null,
      };
    }),
  };
}

export async function cancelMetAttempt(attemptId: string): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  if (!UUID_RE.test(attemptId ?? "")) throw new AppError("NOT_FOUND", "MET attempt was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_met_attempts")
    .update({ status: "CANCELLED" })
    .eq("id", attemptId)
    .eq("institution_id", institutionId)
    .in("status", ["SCHEDULED", "IN_PROGRESS"])
    .select("id")
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) {
    throw new AppError("CONFLICT", "Only scheduled or in-progress attempts can be cancelled.");
  }
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "MET_ATTEMPT_CANCELLED",
    entityType: "ADMISSION_MET_ATTEMPT",
    entityId: attemptId,
    after: { status: "CANCELLED" },
  });
  return { id: attemptId };
}

/**
 * Reschedule a SCHEDULED attempt's availability window.
 * Does not remint the token; does not change scores or history.
 */
export async function rescheduleMetAttempt(
  input: RescheduleMetAttemptInput,
): Promise<{ id: string; availableFrom: string | null; availableUntil: string | null }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  if (!UUID_RE.test(input.attemptId ?? "")) {
    throw new AppError("NOT_FOUND", "MET attempt was not found.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: attempt, error } = await supabase
    .from("admission_met_attempts")
    .select("id, status, available_from, available_until, token_expires_at, met_test_id")
    .eq("id", input.attemptId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!attempt) throw new AppError("NOT_FOUND", "MET attempt was not found.");
  if (attempt.status !== "SCHEDULED") {
    throw new AppError(
      "CONFLICT",
      "Only scheduled attempts that have not started can be rescheduled.",
    );
  }

  const now = Date.now();
  const requestedFrom = parseOptionalDate(input.availableFrom, "availableFrom");
  const requestedUntil = parseOptionalDate(input.availableUntil, "availableUntil");
  const availableFrom = requestedFrom ?? (attempt.available_from as string | null);
  const availableUntil = requestedUntil ?? (attempt.available_until as string | null);

  if (availableUntil && new Date(availableUntil).getTime() <= now) {
    throw new AppError("VALIDATION_ERROR", "The availability window has already ended.", {
      fieldErrors: { availableUntil: "Must be in the future." },
    });
  }
  if (availableFrom && availableUntil && new Date(availableFrom) >= new Date(availableUntil)) {
    throw new AppError("VALIDATION_ERROR", "Available from must be before available until.", {
      fieldErrors: { availableUntil: "Must be after available from." },
    });
  }

  const reason = String(input.reason ?? "").trim();
  if (reason && (reason.length < 10 || reason.length > 1000)) {
    throw new AppError("VALIDATION_ERROR", "Reschedule reason must be 10–1000 characters.", {
      fieldErrors: { retestReason: "Enter 10–1000 characters." },
    });
  }

  const tokenExpiresAt = availableUntil
    ? availableUntil
    : (attempt.token_expires_at as string);

  const { data: updated, error: updateError } = await supabase
    .from("admission_met_attempts")
    .update({
      available_from: availableFrom,
      available_until: availableUntil,
      token_expires_at: tokenExpiresAt,
    })
    .eq("id", input.attemptId)
    .eq("institution_id", institutionId)
    .eq("status", "SCHEDULED")
    .select("id, available_from, available_until")
    .maybeSingle();
  if (updateError || !updated) {
    throw new AppError("CONFLICT", "The attempt could not be rescheduled.");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "MET_ATTEMPT_RESCHEDULED",
    entityType: "ADMISSION_MET_ATTEMPT",
    entityId: input.attemptId,
    before: {
      available_from: attempt.available_from,
      available_until: attempt.available_until,
    },
    after: {
      available_from: availableFrom,
      available_until: availableUntil,
      reason: reason || null,
    },
  });

  return {
    id: input.attemptId,
    availableFrom,
    availableUntil,
  };
}

/**
 * Issue a fresh one-time candidate link for a SCHEDULED attempt.
 * Previous tokens stop working. Does not email and does not change scores.
 */
export async function remintMetAttemptLink(attemptId: string): Promise<{
  attemptId: string;
  metUrl: string;
  tokenExpiresAt: string;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  if (!UUID_RE.test(attemptId ?? "")) throw new AppError("NOT_FOUND", "MET attempt was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data: attempt, error } = await supabase
    .from("admission_met_attempts")
    .select("id, status, available_from, available_until, token_expires_at, met_test_id")
    .eq("id", attemptId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!attempt) throw new AppError("NOT_FOUND", "MET attempt was not found.");
  if (attempt.status !== "SCHEDULED") {
    throw new AppError(
      "CONFLICT",
      "Only scheduled attempts that have not started can receive a replacement link.",
    );
  }
  const now = Date.now();
  if (attempt.available_until && new Date(attempt.available_until).getTime() <= now) {
    throw new AppError("VALIDATION_ERROR", "This attempt’s availability window has ended.");
  }
  if (attempt.available_from && new Date(attempt.available_from).getTime() > now) {
    throw new AppError("VALIDATION_ERROR", "This attempt is not open yet.");
  }

  const { data: test } = await supabase
    .from("admission_met_tests")
    .select("id, status, duration_minutes")
    .eq("id", attempt.met_test_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!test || test.status !== "PUBLISHED") {
    throw new AppError("CONFLICT", "Activate the assessment before copying a candidate link.");
  }

  const tokenExpiresAt = attempt.available_until
    ? String(attempt.available_until)
    : new Date(
        now + TOKEN_DEFAULT_DAYS * 86_400_000 + Number(test.duration_minutes ?? 60) * 60_000,
      ).toISOString();
  const rawToken = mintRawToken();
  const { data: updated, error: updateError } = await supabase
    .from("admission_met_attempts")
    .update({
      token_hash: hashToken(rawToken),
      token_expires_at: tokenExpiresAt,
    })
    .eq("id", attemptId)
    .eq("institution_id", institutionId)
    .eq("status", "SCHEDULED")
    .select("id")
    .maybeSingle();
  if (updateError || !updated) {
    throw new AppError("CONFLICT", "The candidate link could not be refreshed.");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "MET_ATTEMPT_LINK_ISSUED",
    entityType: "ADMISSION_MET_ATTEMPT",
    entityId: attemptId,
    after: { token_expires_at: tokenExpiresAt },
  });

  return {
    attemptId,
    metUrl: `${resolveAppUrl()}/met/${rawToken}`,
    tokenExpiresAt,
  };
}

/** Published tests available for "Send MET" (staff, authenticated client). */
export async function listPublishedMetTestsForSend(): Promise<MetPublishedTestOption[]> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data: tests, error } = await supabase
    .from("admission_met_tests")
    .select(
      "id, code, title, duration_minutes, pass_mark, attempts_allowed, available_from, available_until, delivery_mode" as "id, code, title, duration_minutes, pass_mark, attempts_allowed, available_from, available_until",
    )
    .eq("institution_id", institutionId)
    .eq("status", "PUBLISHED")
    .order("title");
  if (error) throw new AppError("INTERNAL_ERROR");
  const list = tests ?? [];
  if (list.length === 0) return [];

  const { data: questions, error: qError } = await supabase
    .from("admission_met_questions")
    .select("test_id, question_type")
    .eq("institution_id", institutionId)
    .in(
      "test_id",
      list.map((t) => t.id as string),
    );
  if (qError) throw new AppError("INTERNAL_ERROR");

  const stats = new Map<string, { count: number; shortText: boolean }>();
  for (const q of questions ?? []) {
    const key = q.test_id as string;
    const s = stats.get(key) ?? { count: 0, shortText: false };
    s.count += 1;
    if (q.question_type === "SHORT_TEXT") s.shortText = true;
    stats.set(key, s);
  }

  return list
    .map((t) => ({
      id: t.id as string,
      code: t.code as string,
      title: t.title as string,
      duration_minutes: Number(t.duration_minutes),
      pass_mark: Number(t.pass_mark),
      attempts_allowed: Number(t.attempts_allowed),
      available_from: (t.available_from as string | null) ?? null,
      available_until: (t.available_until as string | null) ?? null,
      question_count: stats.get(t.id as string)?.count ?? 0,
      has_short_text: stats.get(t.id as string)?.shortText ?? false,
      delivery_mode: ((t as { delivery_mode?: string }).delivery_mode === "HTML"
        ? "HTML"
        : "NATIVE") as MetPublishedTestOption["delivery_mode"],
    }))
    .filter((t) => t.delivery_mode === "HTML" || t.question_count > 0);
}

// ---------------------------------------------------------------------------
// Public (token holder): service role only. No staff session, no answer key.
// ---------------------------------------------------------------------------

type AttemptRow = {
  id: string;
  institution_id: string;
  application_id: string | null;
  applicant_id: string | null;
  met_test_id: string;
  status: string;
  token_expires_at: string;
  available_from: string | null;
  available_until: string | null;
  started_at: string | null;
  deadline_at: string | null;
  submitted_at: string | null;
  score: number | null;
  max_score: number | null;
  percentage: number | null;
  result: string | null;
  auto_submitted: boolean;
};

type TestRow = {
  id: string;
  title: string;
  description: string | null;
  duration_minutes: number;
  auto_submit_on_timeout: boolean;
  randomize_questions: boolean;
  delivery_mode: "NATIVE" | "HTML";
  html_source: string | null;
  instructions: string | null;
  camera_required: boolean;
  snapshot_interval_minutes: 1 | 2 | 3 | 5;
  monitor_tab_switch: boolean;
  monitor_fullscreen: boolean;
};

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

async function enforceRateLimit(kind: string, tokenHash: string, limit: number) {
  const ok = await consumeAdmissionApiRateLimit({
    bucketKey: `met:${kind}:${tokenHash.slice(0, 32)}`,
    limit,
    windowSeconds: 60,
  });
  if (!ok) throw new AppError("RATE_LIMITED");
}

async function loadAttemptByHash(service: ServiceClient, tokenHash: string): Promise<AttemptRow & { tab_switch_incident_count?: number; malpractice_status?: string | null }> {
  const { data, error } = await service
    .from("admission_met_attempts")
    .select(
      "id, institution_id, application_id, applicant_id, met_test_id, status, token_expires_at, available_from, available_until, started_at, deadline_at, submitted_at, score, max_score, percentage, result, auto_submitted, tab_switch_incident_count, malpractice_status" as "id, institution_id, application_id, applicant_id, met_test_id, status, token_expires_at, available_from, available_until, started_at, deadline_at, submitted_at, score, max_score, percentage, result, auto_submitted",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error && /column|schema cache/i.test(error.message ?? "")) {
    const fallback = await service
      .from("admission_met_attempts")
      .select(
        "id, institution_id, application_id, applicant_id, met_test_id, status, token_expires_at, available_from, available_until, started_at, deadline_at, submitted_at, score, max_score, percentage, result, auto_submitted",
      )
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (fallback.error) {
      logger.error("MET attempt lookup failed", { code: fallback.error.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }
    if (!fallback.data) throw new AppError("NOT_FOUND", INVALID_LINK);
    return fallback.data as unknown as AttemptRow;
  }
  if (error) {
    logger.error("MET attempt lookup failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", INVALID_LINK);
  return data as unknown as AttemptRow & { tab_switch_incident_count?: number; malpractice_status?: string | null };
}

async function loadTest(service: ServiceClient, attempt: AttemptRow): Promise<TestRow> {
  const { data, error } = await service
    .from("admission_met_tests")
    .select(
      "id, title, description, duration_minutes, auto_submit_on_timeout, randomize_questions, delivery_mode, html_source, instructions, camera_required, snapshot_interval_minutes, monitor_tab_switch, monitor_fullscreen" as "id, title, description, duration_minutes, auto_submit_on_timeout, randomize_questions",
    )
    .eq("id", attempt.met_test_id)
    .eq("institution_id", attempt.institution_id)
    .maybeSingle();
  if (error && /column|schema cache/i.test(error.message ?? "")) {
    const fallback = await service
      .from("admission_met_tests")
      .select("id, title, description, duration_minutes, auto_submit_on_timeout, randomize_questions")
      .eq("id", attempt.met_test_id)
      .eq("institution_id", attempt.institution_id)
      .maybeSingle();
    if (fallback.error || !fallback.data) throw new AppError("NOT_FOUND", INVALID_LINK);
    return {
      ...(fallback.data as unknown as TestRow),
      delivery_mode: "NATIVE",
      html_source: null,
      instructions: null,
      camera_required: false,
      snapshot_interval_minutes: 3,
      monitor_tab_switch: true,
      monitor_fullscreen: false,
    };
  }
  if (error || !data) throw new AppError("NOT_FOUND", INVALID_LINK);
  const row = data as unknown as TestRow & { snapshot_interval_minutes?: number };
  const interval = Number(row.snapshot_interval_minutes ?? 3);
  return {
    ...row,
    delivery_mode: row.delivery_mode === "HTML" ? "HTML" : "NATIVE",
    html_source: row.html_source ?? null,
    instructions: row.instructions ?? null,
    camera_required: Boolean(row.camera_required),
    snapshot_interval_minutes:
      interval === 1 || interval === 2 || interval === 5 ? interval : 3,
    monitor_tab_switch: row.monitor_tab_switch == null ? true : Boolean(row.monitor_tab_switch),
    monitor_fullscreen: Boolean(row.monitor_fullscreen),
  };
}

function mapRpcError(error: { message?: string; code?: string }): never {
  const message = error.message ?? "";
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", INVALID_LINK);
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    if (message.includes("token expired") || message.includes("availability ended")) {
      throw new AppError("VALIDATION_ERROR", "This test link has expired.");
    }
    if (message.includes("not yet available")) {
      throw new AppError("VALIDATION_ERROR", "This test is not available yet.");
    }
    if (message.includes("time expired")) {
      throw new AppError("VALIDATION_ERROR", "Time is up for this attempt.");
    }
    if (message.includes("not in progress")) {
      throw new AppError("VALIDATION_ERROR", "This attempt is not in progress.");
    }
    if (message.includes("invalid question")) {
      throw new AppError("VALIDATION_ERROR", "That question is not part of this test.");
    }
    throw new AppError("VALIDATION_ERROR", "This test attempt is no longer available.");
  }
  logger.error("MET runner RPC failed", { code: error.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function summaryFromRow(attempt: AttemptRow, title: string): MetResultSummary {
  return redactApplicantAssessmentResult({
    title,
    status: attempt.status,
    submittedAt: attempt.submitted_at,
    autoSubmitted: Boolean(attempt.auto_submitted),
    score: toNumber(attempt.score),
    maxScore: toNumber(attempt.max_score),
    percentage: toNumber(attempt.percentage),
    result: attempt.result,
    clientReportedScore: toNumber(
      (attempt as AttemptRow & { client_reported_score?: number | null }).client_reported_score,
    ),
  });
}

async function acknowledgeSubmission(attempt: AttemptRow, title: string) {
  if (!attempt.application_id || !attempt.applicant_id) return;
  try {
    await queueAssessmentSubmittedEmail({
      institutionId: attempt.institution_id,
      applicationId: attempt.application_id,
      applicantId: attempt.applicant_id,
      attemptId: attempt.id,
      assessmentName: title,
      submittedAt: attempt.submitted_at ?? new Date().toISOString(),
    });
  } catch (error) {
    logger.warn("Assessment acknowledgment was not queued", {
      code: error instanceof AppError ? error.code : "UNKNOWN",
    });
  }
}

async function runSubmitRpc(service: ServiceClient, tokenHash: string, auto: boolean) {
  const { error } = await service.rpc("admissions_met_submit_attempt", {
    p_token_hash: tokenHash,
    p_auto: auto,
  });
  if (error) mapRpcError(error);
}

async function markExpired(service: ServiceClient, attemptId: string) {
  await service
    .from("admission_met_attempts")
    .update({ status: "EXPIRED", auto_submitted: true })
    .eq("id", attemptId)
    .in("status", ["SCHEDULED", "IN_PROGRESS"]);
}

async function loadTestStats(service: ServiceClient, testId: string) {
  const { data, error } = await service
    .from("admission_met_questions")
    .select("id, marks")
    .eq("test_id", testId);
  if (error) throw new AppError("INTERNAL_ERROR");
  const rows = data ?? [];
  return {
    questionCount: rows.length,
    totalMarks: rows.reduce((sum, r) => sum + Number(r.marks ?? 0), 0),
  };
}

/**
 * Read-only status view for the instructions screen. Applies lazy expiry:
 * an in-progress attempt past its server deadline is auto-submitted (or marked
 * expired when the test disables auto-submit).
 */
export async function getMetAttemptPublicView(rawToken: string): Promise<MetPublicView> {
  requireConfigured();
  const tokenHash = tokenHashOrThrow(rawToken);
  await enforceRateLimit("view", tokenHash, 60);
  const service = createServiceRoleClient();
  return buildPublicView(service, tokenHash, 0);
}

async function buildPublicView(
  service: ServiceClient,
  tokenHash: string,
  depth: number,
): Promise<MetPublicView> {
  const attempt = await loadAttemptByHash(service, tokenHash);
  const test = await loadTest(service, attempt);
  const stats = await loadTestStats(service, test.id);
  const now = Date.now();
  const base = {
    title: test.title,
    description: test.description,
    durationMinutes: Number(test.duration_minutes),
    questionCount: stats.questionCount,
    totalMarks: stats.totalMarks,
    deliveryMode: test.delivery_mode,
    instructions: test.instructions,
    cameraRequired: test.camera_required,
    snapshotIntervalMinutes: test.snapshot_interval_minutes,
    monitorTabSwitch: test.monitor_tab_switch,
    monitorFullscreen: test.monitor_fullscreen,
    availableFrom: attempt.available_from,
    availableUntil: attempt.available_until,
    serverNow: new Date(now).toISOString(),
  };
  const unavailable = (
    reason: "NOT_YET" | "EXPIRED" | "CANCELLED",
    message: string,
  ): MetPublicView => ({ ...base, state: "UNAVAILABLE", reason, message });

  switch (attempt.status) {
    case "CANCELLED":
      return unavailable("CANCELLED", "This test attempt has been cancelled. Contact Admissions.");
    case "SUBMITTED":
    case "PENDING_REVIEW":
      return { ...base, state: "COMPLETED", summary: summaryFromRow(attempt, test.title) };
    case "EXPIRED":
      if (attempt.started_at && test.auto_submit_on_timeout && depth < 1) {
        await runSubmitRpc(service, tokenHash, true);
        const fresh = await loadAttemptByHash(service, tokenHash);
        await acknowledgeSubmission(fresh, test.title);
        return buildPublicView(service, tokenHash, depth + 1);
      }
      return unavailable("EXPIRED", "This test attempt has expired. Contact Admissions.");
    case "IN_PROGRESS": {
      const deadline = attempt.deadline_at ? new Date(attempt.deadline_at).getTime() : null;
      if (deadline !== null && deadline < now) {
        if (test.auto_submit_on_timeout && depth < 1) {
          await runSubmitRpc(service, tokenHash, true);
          const fresh = await loadAttemptByHash(service, tokenHash);
          await acknowledgeSubmission(fresh, test.title);
          return buildPublicView(service, tokenHash, depth + 1);
        }
        await markExpired(service, attempt.id);
        return unavailable("EXPIRED", "Time ran out for this attempt. Contact Admissions.");
      }
      return { ...base, state: "IN_PROGRESS", deadlineAt: attempt.deadline_at as string };
    }
    case "SCHEDULED": {
      if (
        new Date(attempt.token_expires_at).getTime() < now ||
        (attempt.available_until && new Date(attempt.available_until).getTime() < now)
      ) {
        return unavailable("EXPIRED", "This test link has expired. Contact Admissions.");
      }
      if (attempt.available_from && new Date(attempt.available_from).getTime() > now) {
        return unavailable("NOT_YET", "This test is not open yet.");
      }
      return { ...base, state: "READY" };
    }
    default:
      throw new AppError("NOT_FOUND", INVALID_LINK);
  }
}

/**
 * Start (or resume) the attempt via RPC and return questions WITHOUT
 * `correct_answer` / `explanation`. Server `deadline_at` is authoritative.
 */
export async function resolveMetAttemptByToken(rawToken: string): Promise<MetResolveResult> {
  requireConfigured();
  const tokenHash = tokenHashOrThrow(rawToken);
  await enforceRateLimit("start", tokenHash, 30);
  const service = createServiceRoleClient();

  const view = await buildPublicView(service, tokenHash, 0);
  if (view.state === "COMPLETED") return { state: "COMPLETED", summary: view.summary };
  if (view.state === "UNAVAILABLE") {
    return { state: "UNAVAILABLE", reason: view.reason, message: view.message };
  }

  const { data: started, error } = await service.rpc("admissions_met_start_attempt", {
    p_token_hash: tokenHash,
  });
  if (error) mapRpcError(error);
  const payload = (started ?? {}) as Record<string, unknown>;
  const status = String(payload.status ?? "");
  if (status !== "IN_PROGRESS" || !payload.deadline_at) {
    // PENDING_REVIEW or any unexpected state: re-evaluate without exposing questions.
    const again = await buildPublicView(service, tokenHash, 0);
    if (again.state === "COMPLETED") return { state: "COMPLETED", summary: again.summary };
    if (again.state === "UNAVAILABLE") {
      return { state: "UNAVAILABLE", reason: again.reason, message: again.message };
    }
    throw new AppError("VALIDATION_ERROR", "This test attempt is no longer available.");
  }

  const attemptId = String(payload.attempt_id);
  const testId = String(payload.met_test_id);
  const institutionId = String(payload.institution_id);
  const attempt = await loadAttemptByHash(service, tokenHash);
  const test = await loadTest(service, attempt);
  if (test.id !== testId || attempt.institution_id !== institutionId) {
    throw new AppError("NOT_FOUND", INVALID_LINK);
  }

  // Explicit allow-list of columns: answer key and explanation are never selected.
  const { data: questionRows, error: qError } = await service
    .from("admission_met_questions")
    .select("id, question_type, prompt, options, marks, section_label, sort_order, created_at")
    .eq("test_id", testId)
    .eq("institution_id", institutionId)
    .order("sort_order")
    .order("created_at");
  if (qError) throw new AppError("INTERNAL_ERROR");

  let questions: MetRunnerQuestion[] = (questionRows ?? []).map((q) => ({
    id: q.id as string,
    question_type: q.question_type as MetRunnerQuestion["question_type"],
    prompt: q.prompt as string,
    options: Array.isArray(q.options) ? (q.options as unknown[]).map((o) => String(o)) : [],
    marks: Number(q.marks ?? 0),
    section_label: (q.section_label as string | null) ?? null,
  }));
  if (test.randomize_questions && test.delivery_mode !== "HTML") {
    questions = seededShuffle(questions, attemptId);
  }

  const { data: answerRows, error: aError } = await service
    .from("admission_met_attempt_answers")
    .select("question_id, answer")
    .eq("attempt_id", attemptId);
  if (aError) throw new AppError("INTERNAL_ERROR");
  const answers: Record<string, string[]> = {};
  for (const row of answerRows ?? []) {
    const value = Array.isArray(row.answer) ? (row.answer as unknown[]).map((a) => String(a)) : [];
    if (value.length > 0) answers[row.question_id as string] = value;
  }

  const session: MetRunnerSession = {
    attemptId,
    title: test.title,
    description: test.description,
    durationMinutes: Number(test.duration_minutes),
    startedAt: (payload.started_at as string | null) ?? attempt.started_at,
    deadlineAt: String(payload.deadline_at),
    serverNow: new Date().toISOString(),
    totalMarks: questions.reduce((sum, q) => sum + q.marks, 0),
    deliveryMode: test.delivery_mode,
    htmlDocument:
      test.delivery_mode === "HTML" && test.html_source
        ? buildHtmlAssessmentDocument(test.html_source)
        : null,
    cameraRequired: test.camera_required,
    snapshotIntervalMinutes: test.snapshot_interval_minutes,
    monitorTabSwitch: test.monitor_tab_switch,
    monitorFullscreen: test.monitor_fullscreen,
    questions: test.delivery_mode === "HTML" ? [] : questions,
    answers,
    tabSwitchIncidentCount: Number(attempt.tab_switch_incident_count ?? 0),
  };
  return { state: "IN_PROGRESS", session };
}

export type SaveMetAnswerResult = {
  saved: boolean;
  /** True when the server deadline has passed; the client must stop and submit. */
  expired: boolean;
  deadlineAt: string | null;
};

export async function saveMetAnswer(
  rawToken: string,
  questionId: string,
  answer: unknown,
): Promise<SaveMetAnswerResult> {
  requireConfigured();
  const tokenHash = tokenHashOrThrow(rawToken);
  if (!UUID_RE.test(questionId ?? "")) {
    throw new AppError("VALIDATION_ERROR", "That question is not part of this test.");
  }
  await enforceRateLimit("save", tokenHash, 180);
  const service = createServiceRoleClient();

  const attempt = await loadAttemptByHash(service, tokenHash);
  if (attempt.status !== "IN_PROGRESS") {
    if (attempt.status === "EXPIRED") return { saved: false, expired: true, deadlineAt: attempt.deadline_at };
    throw new AppError("VALIDATION_ERROR", "This attempt is not in progress.");
  }
  if (attempt.deadline_at && new Date(attempt.deadline_at).getTime() < Date.now()) {
    return { saved: false, expired: true, deadlineAt: attempt.deadline_at };
  }

  const { data: question, error: qError } = await service
    .from("admission_met_questions")
    .select("id, question_type, options, correct_answer")
    .eq("id", questionId)
    .eq("test_id", attempt.met_test_id)
    .eq("institution_id", attempt.institution_id)
    .maybeSingle();
  if (qError) throw new AppError("INTERNAL_ERROR");
  if (!question) throw new AppError("VALIDATION_ERROR", "That question is not part of this test.");

  let canonical: unknown[];
  try {
    canonical = canonicalizeMetAnswer(
      {
        question_type: question.question_type as string,
        options: question.options,
        correct_answer: question.correct_answer,
      },
      answer,
    );
  } catch (error) {
    throw new AppError(
      "VALIDATION_ERROR",
      error instanceof TypeError || error instanceof RangeError
        ? error.message
        : "Invalid answer.",
      { fieldErrors: { [questionId]: "Invalid answer." } },
    );
  }

  if (canonical.length === 0) {
    // Unanswered: remove the row so grading treats it as skipped (no negative marks).
    const { error } = await service
      .from("admission_met_attempt_answers")
      .delete()
      .eq("attempt_id", attempt.id)
      .eq("question_id", questionId);
    if (error) throw new AppError("INTERNAL_ERROR");
    return { saved: true, expired: false, deadlineAt: attempt.deadline_at };
  }

  const { data, error } = await service.rpc("admissions_met_save_answer", {
    p_token_hash: tokenHash,
    p_question_id: questionId,
    p_answer: canonical,
  });
  if (error) {
    if ((error.message ?? "").includes("time expired")) {
      return { saved: false, expired: true, deadlineAt: attempt.deadline_at };
    }
    mapRpcError(error);
  }
  const payload = (data ?? {}) as Record<string, unknown>;
  return {
    saved: true,
    expired: false,
    deadlineAt: (payload.deadline_at as string | null) ?? attempt.deadline_at,
  };
}

export type SubmitMetAttemptOptions = { auto?: boolean };

export type SubmitMetAttemptResult =
  | { state: "COMPLETED"; summary: MetResultSummary }
  | { state: "UNAVAILABLE"; reason: "EXPIRED" | "CANCELLED"; message: string };

export async function submitMetAttempt(
  rawToken: string,
  options: SubmitMetAttemptOptions = {},
): Promise<SubmitMetAttemptResult> {
  requireConfigured();
  const tokenHash = tokenHashOrThrow(rawToken);
  await enforceRateLimit("submit", tokenHash, 20);
  const service = createServiceRoleClient();

  let attempt = await loadAttemptByHash(service, tokenHash);
  const test = await loadTest(service, attempt);

  if (attempt.status === "CANCELLED") {
    return { state: "UNAVAILABLE", reason: "CANCELLED", message: "This attempt has been cancelled." };
  }
  if (attempt.status === "SUBMITTED" || attempt.status === "PENDING_REVIEW") {
    await acknowledgeSubmission(attempt, test.title);
    return { state: "COMPLETED", summary: summaryFromRow(attempt, test.title) };
  }
  if (attempt.status === "SCHEDULED") {
    throw new AppError("VALIDATION_ERROR", "Start the test before submitting.");
  }

  if (attempt.status === "EXPIRED" && (!attempt.started_at || !test.auto_submit_on_timeout)) {
    return {
      state: "UNAVAILABLE",
      reason: "EXPIRED",
      message: "This test attempt has expired. Contact Admissions.",
    };
  }

  const deadline = attempt.deadline_at ? new Date(attempt.deadline_at).getTime() : null;
  const late = deadline !== null && Date.now() > deadline + SUBMIT_GRACE_MS;
  if (late && !test.auto_submit_on_timeout) {
    await markExpired(service, attempt.id);
    return {
      state: "UNAVAILABLE",
      reason: "EXPIRED",
      message: "Time ran out for this attempt. Contact Admissions.",
    };
  }

  await runSubmitRpc(service, tokenHash, Boolean(options.auto) || late || attempt.status === "EXPIRED");
  attempt = await loadAttemptByHash(service, tokenHash);
  await acknowledgeSubmission(attempt, test.title);
  return { state: "COMPLETED", summary: summaryFromRow(attempt, test.title) };
}

const MONITORING_EVENT_TYPES = new Set([
  "CAMERA_GRANTED",
  "CAMERA_DENIED",
  "CAMERA_DISCONNECTED",
  "TAB_HIDDEN",
  "WINDOW_BLUR",
  "FULLSCREEN_EXIT",
  "CONNECTION_LOST",
  "ATTEMPT_RESUMED",
  "SNAPSHOT_CAPTURED",
  "SNAPSHOT_UPLOAD_FAILED",
]);

export async function recordMetMonitoringEvent(
  rawToken: string,
  eventType: string,
): Promise<MetIncidentResult> {
  if (!MONITORING_EVENT_TYPES.has(eventType)) {
    return { accepted: false, action: "IGNORED", incidentCount: 0 };
  }
  requireConfigured();
  const tokenHash = tokenHashOrThrow(rawToken);
  await enforceRateLimit("monitor", tokenHash, 60);
  const service = createServiceRoleClient();

  // For tab-switch / blur / fullscreen events, use the atomic server-side 3-strike RPC
  // so correlated events deduplicate and the incident counter survives refresh/reconnect.
  if (isTabSwitchIncidentEvent(eventType)) {
    const { data, error } = await service.rpc("admissions_met_record_tab_incident", {
      p_token_hash: tokenHash,
      p_event_type: eventType,
      p_dedup_window_seconds: MET_TAB_SWITCH_DEDUP_WINDOW_SECONDS,
    });
    if (!error && data && typeof data === "object") {
      const payload = data as Record<string, unknown>;
      return {
        accepted: Boolean(payload.accepted),
        action: String(payload.action ?? "LOGGED") as MetIncidentResult["action"],
        incidentCount: Number(payload.incidentCount ?? 0),
        attemptStatus: payload.attemptStatus ? String(payload.attemptStatus) : undefined,
        malpracticeStatus: payload.malpracticeStatus
          ? (String(payload.malpracticeStatus) as MetIncidentResult["malpracticeStatus"])
          : undefined,
      };
    }
    if (error && !/function|schema cache|does not exist/i.test(error.message ?? "")) {
      logger.warn("MET tab incident RPC failed", { code: error.code ?? "UNKNOWN" });
    }
  }

  const attempt = await loadAttemptByHash(service, tokenHash);
  const cameraCheck =
    eventType === "CAMERA_GRANTED" ||
    eventType === "CAMERA_DENIED" ||
    eventType === "CAMERA_DISCONNECTED";
  const accepted =
    attempt.status === "IN_PROGRESS" || (cameraCheck && attempt.status === "SCHEDULED");
  if (!accepted) {
    return {
      accepted: false,
      action: "NOT_IN_PROGRESS",
      incidentCount: Number(attempt.tab_switch_incident_count ?? 0),
      attemptStatus: attempt.status,
    };
  }
  const { error } = await service.from("admission_met_monitoring_events").insert({
    institution_id: attempt.institution_id,
    attempt_id: attempt.id,
    event_type: eventType,
  });
  if (error && !/relation|schema cache|does not exist/i.test(error.message ?? "")) {
    logger.warn("MET monitoring event was not stored", { code: error.code ?? "UNKNOWN" });
  }
  return {
    accepted: true,
    action: "LOGGED",
    incidentCount: Number(attempt.tab_switch_incident_count ?? 0),
    attemptStatus: attempt.status,
  };
}

export async function reviewMetMalpracticeAttempt(input: {
  attemptId: string;
  decision: "CLEARED" | "CONFIRMED_MALPRACTICE";
  remarks: string;
}) {
  await requireAdmissionsAssessmentEvaluator();
  const remarks = String(input.remarks ?? "").trim();
  if (remarks.length < 10 || remarks.length > 1000) {
    throw new AppError("VALIDATION_ERROR", "Review remarks must be between 10 and 1000 characters.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("admissions_met_review_malpractice", {
    p_attempt_id: input.attemptId,
    p_decision: input.decision,
    p_remarks: remarks,
  });
  if (error) {
    if (error.message?.includes("ADMISSIONS_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "You are not authorized to review malpractice attempts.");
    }
    if (error.message?.includes("ADMISSIONS_VALIDATION")) {
      throw new AppError("VALIDATION_ERROR", error.message.replace(/^ADMISSIONS_VALIDATION:\s*/i, ""));
    }
    logger.error("MET malpractice review failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to record malpractice review.");
  }
  return data;
}

export async function submitHtmlMetAttempt(rawToken: string, payload: unknown): Promise<SubmitMetAttemptResult> {
  requireConfigured();
  const parsed = parseHtmlExamSubmission(payload);
  if (!parsed.ok) throw new AppError("VALIDATION_ERROR", parsed.message);
  const tokenHash = tokenHashOrThrow(rawToken);
  await enforceRateLimit("submit", tokenHash, 20);
  const service = createServiceRoleClient();
  const attempt = await loadAttemptByHash(service, tokenHash);
  const test = await loadTest(service, attempt);
  if (test.delivery_mode !== "HTML") {
    throw new AppError("VALIDATION_ERROR", "This assessment does not accept an HTML submission.");
  }
  if (attempt.status === "SUBMITTED" || attempt.status === "PENDING_REVIEW") {
    await acknowledgeSubmission(attempt, test.title);
    return { state: "COMPLETED", summary: summaryFromRow(attempt, test.title) };
  }
  const { error } = await service.rpc("admissions_met_submit_html_attempt", {
    p_token_hash: tokenHash,
    p_payload: {
      answers: parsed.value.answers,
      score: parsed.value.score,
      maxMarks: parsed.value.maxMarks,
      durationSeconds: parsed.value.durationSeconds,
      completedAt: parsed.value.completedAt,
    },
  });
  if (error) {
    if (/function|schema cache|does not exist/i.test(error.message ?? "")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "This HTML assessment cannot be submitted yet. Contact your administrator.",
      );
    }
    mapRpcError(error);
  }
  const fresh = await loadAttemptByHash(service, tokenHash);
  await acknowledgeSubmission(fresh, test.title);
  return { state: "COMPLETED", summary: summaryFromRow(fresh, test.title) };
}

/**
 * Result after submit. Score/percentage/result only — never answers, the key,
 * or explanations. PENDING_REVIEW attempts expose no score.
 */
export async function getMetResultSummary(rawToken: string): Promise<MetResultSummary> {
  requireConfigured();
  const tokenHash = tokenHashOrThrow(rawToken);
  await enforceRateLimit("result", tokenHash, 60);
  const service = createServiceRoleClient();
  const attempt = await loadAttemptByHash(service, tokenHash);
  if (attempt.status !== "SUBMITTED" && attempt.status !== "PENDING_REVIEW") {
    throw new AppError("VALIDATION_ERROR", "This attempt has not been submitted yet.");
  }
  const test = await loadTest(service, attempt);
  return summaryFromRow(attempt, test.title);
}
