import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import type {
  AdmissionMetQuestion,
  AdmissionMetQuestionType,
  AdmissionMetTestDetail,
  AdmissionMetTestListItem,
} from "@/lib/admissions/met-tests";
import { htmlAssessmentPublishErrors } from "@/lib/admissions/html-assessment";
import { chunkIds } from "@/lib/admissions/application-search";
import {
  summarizeAssessmentCenter,
  countsForTest,
  type AssessmentAttemptSnapshot,
  type AssessmentCenterAttemptRow,
  type AssessmentTestSnapshot,
} from "@/lib/admissions/assessment-center";
import { sortMetAnswerKeyByOptions } from "@/lib/admissions/met-runner";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsApplicationsWriter } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { admissionApplicantDisplayName } from "@/types/admissions";

export {
  MET_RUNNER_READY,
  type AdmissionMetQuestion,
  type AdmissionMetQuestionType,
  type AdmissionMetTestDetail,
  type AdmissionMetTestListItem,
  type AdmissionMetTestStatus,
} from "@/lib/admissions/met-tests";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

const TEST_COLUMNS =
  "id, institution_id, code, title, description, status, duration_minutes, pass_mark, attempts_allowed, available_from, available_until, auto_submit_on_timeout, randomize_questions, created_at, updated_at";
const TEST_CENTER_COLUMNS =
  TEST_COLUMNS +
  ", delivery_mode, html_source, instructions, camera_required, snapshot_interval_minutes, monitor_tab_switch, monitor_fullscreen, content_version";
/** Assessment Center list projection — excludes bulky html_source payloads. */
const TEST_CENTER_LIST_COLUMNS =
  TEST_COLUMNS +
  ", delivery_mode, instructions, camera_required, snapshot_interval_minutes, monitor_tab_switch, monitor_fullscreen, content_version";
/** Soft-nav Overview/Library critical path — minimal columns only. */
const TEST_CENTER_NAV_COLUMNS =
  "id, institution_id, code, title, status, duration_minutes, pass_mark, delivery_mode, created_at, updated_at";

function isMissingColumn(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  return error?.code === "42703" || error?.code === "PGRST204" || /column .* does not exist/i.test(message);
}

const CODE_MIGRATION_MESSAGE =
  "Assessment codes cannot be assigned until the assessment code migration is applied. Nothing was saved.";

function isMissingAllocator(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  return (
    error?.code === "PGRST202" ||
    /could not find the function/i.test(message) ||
    /admissions_allocate_assessment_code/i.test(message)
  );
}

async function allocateAssessmentCode(
  institutionId: string,
  deliveryMode: "NATIVE" | "HTML",
): Promise<string> {
  const service = createServiceRoleClient();
  const { data, error } = await service.rpc("admissions_allocate_assessment_code", {
    p_institution_id: institutionId,
    p_delivery_mode: deliveryMode,
  });
  if (error) {
    if (isMissingAllocator(error)) {
      throw new AppError("VALIDATION_ERROR", CODE_MIGRATION_MESSAGE);
    }
    logger.error("Assessment code allocation failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "The assessment code could not be assigned. Nothing was saved.");
  }
  if (typeof data !== "string" || !data.trim()) {
    throw new AppError("INTERNAL_ERROR", "The assessment code could not be assigned. Nothing was saved.");
  }
  return data.trim();
}

function mapTestRow(row: Record<string, unknown>): AdmissionMetTestListItem {
  const interval = Number(row.snapshot_interval_minutes ?? 3);
  return {
    ...(row as AdmissionMetTestListItem),
    delivery_mode: row.delivery_mode === "HTML" ? "HTML" : "NATIVE",
    html_source: (row.html_source as string | null) ?? null,
    instructions: (row.instructions as string | null) ?? null,
    camera_required: Boolean(row.camera_required),
    snapshot_interval_minutes:
      interval === 1 || interval === 2 || interval === 5 ? interval : 3,
    monitor_tab_switch: row.monitor_tab_switch == null ? true : Boolean(row.monitor_tab_switch),
    monitor_fullscreen: Boolean(row.monitor_fullscreen),
    content_version: Number(row.content_version ?? 1),
  };
}

function mapWriteError(error: { message?: string; code?: string } | null, conflict: string) {
  if (error?.code === "23505") throw new AppError("CONFLICT", conflict);
  logger.error("Admissions MET test mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function mapQuestionRow(row: Record<string, unknown>): AdmissionMetQuestion {
  return {
    id: row.id as string,
    question_type: row.question_type as AdmissionMetQuestionType,
    prompt: row.prompt as string,
    options: (row.options as unknown[]) ?? [],
    correct_answer: (row.correct_answer as unknown[]) ?? [],
    marks: Number(row.marks ?? 1),
    negative_marks: Number(row.negative_marks ?? 0),
    explanation: (row.explanation as string | null) ?? null,
    section_label: (row.section_label as string | null) ?? null,
    difficulty: (row.difficulty as string | null) ?? null,
    is_required: row.is_required == null ? true : Boolean(row.is_required),
    sort_order: Number(row.sort_order ?? 0),
  };
}

export async function listMetTests(): Promise<AdmissionMetTestListItem[]> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const supabase = await createAuthenticatedServerClient();
  const extended = await supabase
    .from("admission_met_tests")
    .select(TEST_CENTER_LIST_COLUMNS as unknown as typeof TEST_COLUMNS)
    .eq("institution_id", ctx.session.user.institution_id)
    .neq("status", "ARCHIVED")
    .order("updated_at", { ascending: false });
  const result =
    extended.error && isMissingColumn(extended.error)
      ? await supabase
          .from("admission_met_tests")
          .select(TEST_COLUMNS)
          .eq("institution_id", ctx.session.user.institution_id)
          .neq("status", "ARCHIVED")
          .order("updated_at", { ascending: false })
      : extended;
  if (result.error) throw new AppError("INTERNAL_ERROR");
  return ((result.data ?? []) as unknown as Record<string, unknown>[]).map((row) => mapTestRow(row));
}

export async function getMetTestDetail(testId: string): Promise<AdmissionMetTestDetail> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: test, error } = await supabase
    .from("admission_met_tests")
    .select("*")
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!test) throw new AppError("NOT_FOUND", "MET test was not found.");

  const { data: questions, error: qError } = await supabase
    .from("admission_met_questions")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("test_id", testId)
    .order("sort_order")
    .order("created_at");
  if (qError) throw new AppError("INTERNAL_ERROR");

  return {
    ...mapTestRow(test as Record<string, unknown>),
    questions: (questions ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>)),
  };
}

export async function createMetTest(
  input: {
    code?: string;
    title: string;
    description?: string | null;
    durationMinutes?: number;
    passMark?: number;
    attemptsAllowed?: number;
    deliveryMode?: "NATIVE" | "HTML";
  },
  clientInstitutionId: string,
): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const title = input.title.trim();
  if (!title) {
    throw new AppError("VALIDATION_ERROR", "An assessment name is required.");
  }
  const deliveryMode = input.deliveryMode === "HTML" ? "HTML" : "NATIVE";
  const supabase = await createAuthenticatedServerClient();
  if (deliveryMode === "HTML") {
    const probe = await supabase.from("admission_met_tests").select("delivery_mode").limit(1);
    if (probe.error && isMissingColumn(probe.error)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "HTML assessments need the assessment center migration before they can be saved.",
      );
    }
  }
  const code = await allocateAssessmentCode(institutionId, deliveryMode);

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .insert({
      institution_id: institutionId,
      code,
      title,
      description: input.description?.trim() || null,
      status: "DRAFT",
      duration_minutes: input.durationMinutes ?? 60,
      pass_mark: input.passMark ?? 40,
      attempts_allowed: input.attemptsAllowed ?? 1,
      delivery_mode: deliveryMode,
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error && isMissingColumn(error)) {
    if (input.deliveryMode === "HTML") {
      throw new AppError(
        "VALIDATION_ERROR",
        "HTML assessments need the assessment center migration before they can be saved.",
      );
    }
    const retry = await supabase
      .from("admission_met_tests")
      .insert({
        institution_id: institutionId,
        code,
        title,
        description: input.description?.trim() || null,
        status: "DRAFT",
        duration_minutes: input.durationMinutes ?? 60,
        pass_mark: input.passMark ?? 40,
        attempts_allowed: input.attemptsAllowed ?? 1,
        created_by: ctx.session.user.id,
        updated_by: ctx.session.user.id,
      })
      .select("*")
      .single();
    if (retry.error) mapWriteError(retry.error, "A MET test with this code already exists.");
    return mapTestRow(retry.data as Record<string, unknown>);
  }
  if (error) mapWriteError(error, "A MET test with this code already exists.");
  return mapTestRow(row as Record<string, unknown>);
}

export async function updateMetTestDraft(
  input: {
    id: string;
    code?: string;
    title?: string;
    description?: string | null;
    durationMinutes?: number;
    passMark?: number;
    attemptsAllowed?: number;
    availableFrom?: string | null;
    availableUntil?: string | null;
    autoSubmitOnTimeout?: boolean;
    randomizeQuestions?: boolean;
    instructions?: string | null;
    htmlSource?: string | null;
    cameraRequired?: boolean;
    snapshotIntervalMinutes?: 1 | 2 | 3 | 5;
    monitorTabSwitch?: boolean;
    monitorFullscreen?: boolean;
  },
  clientInstitutionId: string,
): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: existing } = await supabase
    .from("admission_met_tests")
    .select("id, status")
    .eq("id", input.id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "MET test was not found.");
  if (existing.status !== "DRAFT") {
    throw new AppError("CONFLICT", "Only draft MET tests can be edited.");
  }

  const patch: Record<string, unknown> = { updated_by: ctx.session.user.id };
  if (input.title !== undefined) patch.title = input.title.trim();
  if (input.description !== undefined) patch.description = input.description?.trim() || null;
  if (input.durationMinutes !== undefined) patch.duration_minutes = input.durationMinutes;
  if (input.passMark !== undefined) patch.pass_mark = input.passMark;
  if (input.attemptsAllowed !== undefined) patch.attempts_allowed = input.attemptsAllowed;
  if (input.availableFrom !== undefined) patch.available_from = input.availableFrom;
  if (input.availableUntil !== undefined) patch.available_until = input.availableUntil;
  if (input.autoSubmitOnTimeout !== undefined) patch.auto_submit_on_timeout = input.autoSubmitOnTimeout;
  if (input.randomizeQuestions !== undefined) patch.randomize_questions = input.randomizeQuestions;
  if (input.instructions !== undefined) patch.instructions = input.instructions?.trim() || null;
  if (input.htmlSource !== undefined) {
    if ((input.htmlSource?.length ?? 0) > 400_000) {
      throw new AppError("VALIDATION_ERROR", "HTML is too large to save.");
    }
    patch.html_source = input.htmlSource;
  }
  if (input.cameraRequired !== undefined) patch.camera_required = input.cameraRequired;
  if (input.snapshotIntervalMinutes !== undefined) {
    patch.snapshot_interval_minutes = input.snapshotIntervalMinutes;
  }
  if (input.monitorTabSwitch !== undefined) patch.monitor_tab_switch = input.monitorTabSwitch;
  if (input.monitorFullscreen !== undefined) patch.monitor_fullscreen = input.monitorFullscreen;

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .update(patch)
    .eq("id", input.id)
    .eq("institution_id", institutionId)
    .eq("status", "DRAFT")
    .select("*")
    .single();
  if (error && isMissingColumn(error)) {
    const needsMigration =
      Boolean(input.htmlSource?.trim()) ||
      input.cameraRequired === true ||
      input.monitorFullscreen === true ||
      Boolean(input.instructions?.trim());
    if (needsMigration) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Those assessment settings need the assessment center migration before they can be saved.",
      );
    }
    const basePatch = { ...patch };
    delete basePatch.instructions;
    delete basePatch.html_source;
    delete basePatch.camera_required;
    delete basePatch.snapshot_interval_minutes;
    delete basePatch.monitor_tab_switch;
    delete basePatch.monitor_fullscreen;
    const retry = await supabase
      .from("admission_met_tests")
      .update(basePatch)
      .eq("id", input.id)
      .eq("institution_id", institutionId)
      .eq("status", "DRAFT")
      .select("*")
      .single();
    if (retry.error) mapWriteError(retry.error, "A MET test with this code already exists.");
    if (!retry.data) throw new AppError("CONFLICT", "Only draft MET tests can be edited.");
    return mapTestRow(retry.data as Record<string, unknown>);
  }
  if (error) mapWriteError(error, "A MET test with this code already exists.");
  if (!row) throw new AppError("CONFLICT", "Only draft MET tests can be edited.");
  return mapTestRow(row as Record<string, unknown>);
}

export async function saveMetQuestions(
  testId: string,
  questions: AdmissionMetQuestion[],
  clientInstitutionId: string,
): Promise<AdmissionMetQuestion[]> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: test } = await supabase
    .from("admission_met_tests")
    .select("id, status")
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!test) throw new AppError("NOT_FOUND", "MET test was not found.");
  if (test.status !== "DRAFT") {
    throw new AppError("CONFLICT", "Only draft MET tests can be edited.");
  }

  for (const q of questions) {
    if (!q.prompt.trim()) {
      throw new AppError("VALIDATION_ERROR", "Each question needs a prompt.");
    }
  }

  // Make auto-scored answer keys comparable with what the runner stores:
  // choice keys must be real options; multi-choice keys follow option order.
  questions = questions.map((q) => {
    const options = q.options ?? [];
    const key = q.correct_answer ?? [];
    if (q.question_type === "SINGLE_CHOICE") {
      if (options.length < 2) {
        throw new AppError("VALIDATION_ERROR", "Single-choice questions need at least two options.");
      }
      if (key.length !== 1 || !options.some((o) => String(o) === String(key[0]))) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Single-choice questions need exactly one correct answer that matches an option.",
        );
      }
    } else if (q.question_type === "MULTIPLE_CHOICE") {
      if (options.length < 2) {
        throw new AppError("VALIDATION_ERROR", "Multiple-choice questions need at least two options.");
      }
      if (key.length < 1 || !key.every((k) => options.some((o) => String(o) === String(k)))) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Multiple-choice correct answers must each match an option.",
        );
      }
      return { ...q, correct_answer: sortMetAnswerKeyByOptions(options, Array.from(new Set(key.map(String)))) };
    } else if (q.difficulty === "SHORT_ANSWER") {
      if ((q.correct_answer ?? []).length !== 1 || !String(q.correct_answer?.[0] ?? "").trim()) {
        throw new AppError("VALIDATION_ERROR", "Short-answer questions need one exact correct answer.");
      }
    } else if (q.difficulty === "DESCRIPTIVE") {
      return { ...q, correct_answer: [], question_type: "SHORT_TEXT" as const };
    } else if (q.question_type === "NUMBER") {
      if (key.length !== 1 || !Number.isFinite(Number(key[0])) || String(key[0]).trim() === "") {
        throw new AppError("VALIDATION_ERROR", "Number questions need exactly one numeric correct answer.");
      }
    }
    return q;
  });

  const { error: deleteError } = await supabase
    .from("admission_met_questions")
    .delete()
    .eq("institution_id", institutionId)
    .eq("test_id", testId);
  if (deleteError) throw new AppError("INTERNAL_ERROR");

  if (questions.length === 0) return [];

  const rows = questions.map((q, index) => ({
    institution_id: institutionId,
    test_id: testId,
    question_type: q.question_type,
    prompt: q.prompt.trim(),
    options: q.options ?? [],
    correct_answer: q.correct_answer ?? [],
    marks: q.marks ?? 1,
    negative_marks: q.negative_marks ?? 0,
    explanation: q.explanation?.trim() || null,
    section_label: q.section_label?.trim() || null,
    difficulty: q.difficulty?.trim() || null,
    is_required: q.is_required !== false,
    sort_order: q.sort_order ?? index,
  }));
  let insertedResult = await supabase.from("admission_met_questions").insert(rows).select("*");
  if (insertedResult.error && isMissingColumn(insertedResult.error)) {
    insertedResult = await supabase
      .from("admission_met_questions")
      .insert(rows.map(({ is_required: _required, ...row }) => row))
      .select("*");
  }
  if (insertedResult.error) mapWriteError(insertedResult.error, "Unable to save MET questions.");
  const saved = (insertedResult.data ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>));
  if (saved.length !== rows.length) {
    throw new AppError("INTERNAL_ERROR", "The questions were not stored.");
  }
  return saved;
}

export async function publishMetTest(testId: string, clientInstitutionId: string): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: test } = await supabase
    .from("admission_met_tests")
    .select("*")
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!test) throw new AppError("NOT_FOUND", "MET test was not found.");
  if (test.status !== "DRAFT") {
    throw new AppError("CONFLICT", "Only draft MET tests can be published.");
  }

  const deliveryMode = test.delivery_mode === "HTML" ? "HTML" : "NATIVE";
  if (deliveryMode === "HTML") {
    const problems = htmlAssessmentPublishErrors((test.html_source as string | null) ?? null, {
      cameraRequired: Boolean(test.camera_required),
    });
    if (problems.length > 0) throw new AppError("VALIDATION_ERROR", problems[0]);
  } else {
    const { count, error: countError } = await supabase
      .from("admission_met_questions")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("test_id", testId);
    if (countError) throw new AppError("INTERNAL_ERROR");
    if (!count || count < 1) {
      throw new AppError("VALIDATION_ERROR", "Add at least one question before publishing.");
    }
  }

  const patch: Record<string, unknown> = { status: "PUBLISHED", updated_by: ctx.session.user.id };
  if (typeof test.content_version === "number") {
    patch.content_version = Number(test.content_version) + 1;
  }

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .update(patch)
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .eq("status", "DRAFT")
    .select("*")
    .single();
  if (error || !row) throw new AppError("CONFLICT", "Unable to publish MET test.");
  return mapTestRow(row as Record<string, unknown>);
}

export async function archiveMetTest(testId: string, clientInstitutionId: string): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: existing, error: loadError } = await supabase
    .from("admission_met_tests")
    .select("id, status")
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (loadError) throw new AppError("INTERNAL_ERROR");
  if (!existing) throw new AppError("NOT_FOUND", "MET test was not found.");
  if (existing.status === "ARCHIVED") {
    throw new AppError("CONFLICT", "This assessment is already archived.");
  }

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .update({ status: "ARCHIVED", updated_by: ctx.session.user.id })
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error || !row) throw new AppError("NOT_FOUND", "MET test was not found.");
  return mapTestRow(row as Record<string, unknown>);
}

/** Temporarily stop new assignments while keeping history and active attempts. */
export async function deactivateMetTest(
  testId: string,
  clientInstitutionId: string,
): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .update({ status: "INACTIVE", updated_by: ctx.session.user.id })
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .eq("status", "PUBLISHED")
    .select("*")
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!row) {
    throw new AppError("CONFLICT", "Only active (published) assessments can be deactivated.");
  }
  return mapTestRow(row as Record<string, unknown>);
}

/** Restore an inactive assessment so it can be assigned again. */
export async function activateMetTest(
  testId: string,
  clientInstitutionId: string,
): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .update({ status: "PUBLISHED", updated_by: ctx.session.user.id })
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .eq("status", "INACTIVE")
    .select("*")
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!row) {
    throw new AppError("CONFLICT", "Only inactive assessments can be activated. Publish drafts instead.");
  }
  return mapTestRow(row as Record<string, unknown>);
}

/** Permanently remove an unused draft. Published history must be archived, not deleted. */
export async function deleteMetTestDraft(
  testId: string,
  clientInstitutionId: string,
): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: test, error: loadError } = await supabase
    .from("admission_met_tests")
    .select("id, status")
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (loadError) throw new AppError("INTERNAL_ERROR");
  if (!test) throw new AppError("NOT_FOUND", "MET test was not found.");
  if (test.status !== "DRAFT") {
    throw new AppError("CONFLICT", "Only unused drafts can be deleted. Archive published assessments instead.");
  }

  const { count, error: countError } = await supabase
    .from("admission_met_attempts")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("met_test_id", testId);
  if (countError) throw new AppError("INTERNAL_ERROR");
  if ((count ?? 0) > 0) {
    throw new AppError("CONFLICT", "This draft already has attempts and cannot be deleted.");
  }

  const { error: qError } = await supabase
    .from("admission_met_questions")
    .delete()
    .eq("institution_id", institutionId)
    .eq("test_id", testId);
  if (qError) throw new AppError("INTERNAL_ERROR");

  const { data: deleted, error } = await supabase
    .from("admission_met_tests")
    .delete()
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .eq("status", "DRAFT")
    .select("id")
    .maybeSingle();
  if (error || !deleted) throw new AppError("CONFLICT", "The draft could not be deleted.");
  return { id: testId };
}

export async function duplicateMetTest(
  testId: string,
  input: { title?: string },
  clientInstitutionId: string,
): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const detail = await getMetTestDetail(testId);
  const created = await createMetTest(
    {
      title: input.title?.trim() || `${detail.title} (copy)`,
      description: detail.description,
      durationMinutes: detail.duration_minutes,
      passMark: detail.pass_mark,
      attemptsAllowed: detail.attempts_allowed,
      deliveryMode: detail.delivery_mode,
    },
    clientInstitutionId,
  );
  if (
    detail.delivery_mode === "HTML" ||
    detail.instructions ||
    detail.camera_required ||
    detail.monitor_fullscreen ||
    detail.monitor_tab_switch === false ||
    detail.snapshot_interval_minutes !== 3 ||
    detail.html_source ||
    detail.auto_submit_on_timeout === false ||
    detail.randomize_questions
  ) {
    await updateMetTestDraft(
      {
        id: created.id,
        instructions: detail.instructions,
        htmlSource: detail.html_source,
        cameraRequired: detail.camera_required,
        snapshotIntervalMinutes: detail.snapshot_interval_minutes,
        monitorTabSwitch: detail.monitor_tab_switch,
        monitorFullscreen: detail.monitor_fullscreen,
        autoSubmitOnTimeout: detail.auto_submit_on_timeout,
        randomizeQuestions: detail.randomize_questions,
      },
      clientInstitutionId,
    );
  }
  if (detail.questions.length > 0 && detail.delivery_mode !== "HTML") {
    await saveMetQuestions(created.id, detail.questions, clientInstitutionId);
  }
  return created;
}

const ATTEMPT_CENTER_COLUMNS =
  "id, met_test_id, application_id, status, result, score_verification, score, max_score";
const ATTEMPT_CENTER_FALLBACK = "id, met_test_id, application_id, status, result";

/** Left joins — missing applicant/offering must not drop the application row. */
const APPLICATION_ENRICH_SELECT = `
  id,
  application_number,
  admission_applicants!admission_applications_applicant_id_fkey (
    first_name, middle_name, last_name
  ),
  admission_program_offerings!admission_applications_admission_program_offering_id_fkey (
    programmes!admission_program_offerings_programme_id_fkey ( name )
  )
`;

/** Larger than search chunks: hydrate payloads are id.in filters only (no OR clauses). */
const ATTEMPT_APPLICATION_HYDRATE_CHUNK = 100;
const ATTEMPT_APPLICATION_HYDRATE_CONCURRENCY = 4;

function oneJoin<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

async function hydrateAttemptApplications(
  institutionId: string,
  applicationIds: string[],
): Promise<Map<string, { application_number: string; applicant_name: string; programme_name: string }>> {
  const map = new Map<string, { application_number: string; applicant_name: string; programme_name: string }>();
  const unique = [...new Set(applicationIds.filter(Boolean))];
  if (unique.length === 0) return map;
  const supabase = await createAuthenticatedServerClient();
  const chunks = chunkIds(unique, ATTEMPT_APPLICATION_HYDRATE_CHUNK);

  const runChunk = async (ids: string[]) => {
    const { data, error } = await supabase
      .from("admission_applications")
      .select(APPLICATION_ENRICH_SELECT)
      .eq("institution_id", institutionId)
      .in("id", ids);
    if (error) {
      logger.error("Assessment center application hydrate failed", { code: error.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of data ?? []) {
      const record = row as Record<string, unknown>;
      const applicant = oneJoin(
        record.admission_applicants as
          | { first_name: string; middle_name: string | null; last_name: string }
          | { first_name: string; middle_name: string | null; last_name: string }[]
          | null,
      );
      const offering = oneJoin(
        record.admission_program_offerings as
          | { programmes: { name: string } | { name: string }[] | null }
          | { programmes: { name: string } | { name: string }[] | null }[]
          | null,
      );
      const programme = oneJoin(offering?.programmes ?? null);
      map.set(record.id as string, {
        application_number: (record.application_number as string) ?? "",
        applicant_name: applicant ? admissionApplicantDisplayName(applicant) : "Applicant",
        programme_name: programme?.name ?? "—",
      });
    }
  };

  // Bounded parallelism — sequential 40-id chunks were the dominant correct-data cost.
  for (let i = 0; i < chunks.length; i += ATTEMPT_APPLICATION_HYDRATE_CONCURRENCY) {
    const batch = chunks.slice(i, i + ATTEMPT_APPLICATION_HYDRATE_CONCURRENCY);
    await Promise.all(batch.map((ids) => runChunk(ids)));
  }
  return map;
}

async function loadAttemptSnapshots(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
): Promise<{
  rows: Record<string, unknown>[];
  baseAttempts: AssessmentAttemptSnapshot[];
}> {
  const extendedAttempts = await supabase
    .from("admission_met_attempts")
    .select(ATTEMPT_CENTER_COLUMNS as "id, met_test_id, application_id, status, result")
    .eq("institution_id", institutionId);
  const attemptQuery =
    extendedAttempts.error && isMissingColumn(extendedAttempts.error)
      ? await supabase
          .from("admission_met_attempts")
          .select(ATTEMPT_CENTER_FALLBACK)
          .eq("institution_id", institutionId)
      : extendedAttempts;
  if (attemptQuery.error) throw new AppError("INTERNAL_ERROR");
  const rows = (attemptQuery.data ?? []) as unknown as Record<string, unknown>[];
  const baseAttempts: AssessmentAttemptSnapshot[] = rows.map((row) => ({
    id: row.id as string,
    met_test_id: row.met_test_id as string,
    application_id: row.application_id as string,
    status: row.status as string,
    result: (row.result as "PASS" | "FAIL" | null) ?? null,
    score_verification:
      (row.score_verification as AssessmentAttemptSnapshot["score_verification"]) ??
      (row.status === "PENDING_REVIEW" ? "PENDING_REVIEW" : "SERVER"),
  }));
  return { rows, baseAttempts };
}

/**
 * Critical Assessment Center path: test catalog only.
 * Marks aggregation, attempt table scan, attempt-derived stats, and
 * Assigned/Results hydrate run after paint via `listAssessmentCenterAttempts`
 * so soft-nav can paint Overview/Library without waiting on heavy joins.
 */
async function listMetTestsForCenterNav(): Promise<{
  tests: AdmissionMetTestListItem[];
  assessmentSchemaReady: boolean;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const supabase = await createAuthenticatedServerClient();
  const extended = await supabase
    .from("admission_met_tests")
    .select(TEST_CENTER_NAV_COLUMNS as unknown as typeof TEST_COLUMNS)
    .eq("institution_id", ctx.session.user.institution_id)
    .neq("status", "ARCHIVED")
    .order("updated_at", { ascending: false });
  if (extended.error && isMissingColumn(extended.error)) {
    const fallback = await supabase
      .from("admission_met_tests")
      .select("id, institution_id, code, title, status, duration_minutes, pass_mark, created_at, updated_at")
      .eq("institution_id", ctx.session.user.institution_id)
      .neq("status", "ARCHIVED")
      .order("updated_at", { ascending: false });
    if (fallback.error) throw new AppError("INTERNAL_ERROR");
    return {
      tests: ((fallback.data ?? []) as unknown as Record<string, unknown>[]).map((row) =>
        mapTestRow(row),
      ),
      assessmentSchemaReady: false,
    };
  }
  if (extended.error) throw new AppError("INTERNAL_ERROR");
  return {
    tests: ((extended.data ?? []) as unknown as Record<string, unknown>[]).map((row) =>
      mapTestRow(row),
    ),
    assessmentSchemaReady: true,
  };
}

export async function getAssessmentCenterSnapshot() {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  // Phase 5: QA/typical attempt volumes are small; a deferred server action paid a
  // second full auth tax (~6s) that dwarfed the queries. Keep attempts+marks+hydrate
  // on this RSC request so correct Overview/Assigned data shares catalog auth.
  const [testsResult, attemptBundle, questionQuery] = await Promise.all([
    supabase
      .from("admission_met_tests")
      .select(TEST_CENTER_NAV_COLUMNS as unknown as typeof TEST_COLUMNS)
      .eq("institution_id", institutionId)
      .neq("status", "ARCHIVED")
      .order("updated_at", { ascending: false }),
    loadAttemptSnapshots(supabase, institutionId),
    supabase
      .from("admission_met_questions")
      .select("test_id, marks")
      .eq("institution_id", institutionId),
  ]);

  let tests: AdmissionMetTestListItem[];
  let assessmentSchemaReady = true;
  if (testsResult.error && isMissingColumn(testsResult.error)) {
    const fallback = await supabase
      .from("admission_met_tests")
      .select("id, institution_id, code, title, status, duration_minutes, pass_mark, created_at, updated_at")
      .eq("institution_id", institutionId)
      .neq("status", "ARCHIVED")
      .order("updated_at", { ascending: false });
    if (fallback.error) throw new AppError("INTERNAL_ERROR");
    tests = ((fallback.data ?? []) as unknown as Record<string, unknown>[]).map((row) =>
      mapTestRow(row),
    );
    assessmentSchemaReady = false;
  } else if (testsResult.error) {
    throw new AppError("INTERNAL_ERROR");
  } else {
    tests = ((testsResult.data ?? []) as unknown as Record<string, unknown>[]).map((row) =>
      mapTestRow(row),
    );
  }
  if (questionQuery.error) throw new AppError("INTERNAL_ERROR");

  const maxMarks = new Map<string, number>();
  for (const row of questionQuery.data ?? []) {
    const id = row.test_id as string;
    maxMarks.set(id, (maxMarks.get(id) ?? 0) + Number(row.marks ?? 0));
  }
  const { rows, baseAttempts } = attemptBundle;
  const testById = new Map(tests.map((test) => [test.id, test]));
  const catalog: AssessmentTestSnapshot[] = tests.map((item) => ({
    id: item.id,
    code: item.code,
    title: item.title,
    status: item.status,
    duration_minutes: item.duration_minutes,
    pass_mark: item.pass_mark,
    delivery_mode: item.delivery_mode,
    max_marks: item.delivery_mode === "HTML" ? item.pass_mark : (maxMarks.get(item.id) ?? 0),
  }));

  // Accurate KPIs/marks/scores on RSC. Applicant labels hydrate after paint —
  // Assigned/Results stay pending until names merge (placeholders never shown as final).
  const attempts: AssessmentCenterAttemptRow[] = rows.map((row) => {
    const applicationId = row.application_id as string;
    const test = testById.get(row.met_test_id as string);
    const scoreRaw = row.score;
    const maxRaw = row.max_score;
    return {
      id: row.id as string,
      met_test_id: row.met_test_id as string,
      application_id: applicationId,
      status: row.status as string,
      result: (row.result as "PASS" | "FAIL" | null) ?? null,
      score_verification:
        (row.score_verification as AssessmentAttemptSnapshot["score_verification"]) ??
        (row.status === "PENDING_REVIEW" ? "PENDING_REVIEW" : "SERVER"),
      applicant_name: "Applicant",
      application_number: "—",
      programme_name: "—",
      test_title: test?.title ?? "Assessment",
      test_code: test?.code ?? "",
      score: scoreRaw == null || scoreRaw === "" ? null : Number(scoreRaw),
      max_score: maxRaw == null || maxRaw === "" ? null : Number(maxRaw),
    };
  });

  return {
    tests: tests.map((item) => ({
      ...item,
      max_marks: item.delivery_mode === "HTML" ? null : (maxMarks.get(item.id) ?? 0),
      ...countsForTest(item.id, baseAttempts),
    })),
    attempts,
    // Stats are complete on RSC; only applicant-label hydrate is deferred.
    deferAttempts: false as const,
    deferApplicationHydrate: true as const,
    stats: summarizeAssessmentCenter(catalog, baseAttempts),
    assessmentSchemaReady,
    assessmentCodesReady: false,
  };
}

/**
 * Attempt-derived Overview/Library correctness: snapshots + marks + stats.
 * Application name/programme hydrate is a separate follow-up so KPI readiness
 * is not blocked by Assigned/Results enrichment round-trips.
 */
export async function listAssessmentCenterAttempts(): Promise<{
  attempts: AssessmentCenterAttemptRow[];
  stats: ReturnType<typeof summarizeAssessmentCenter>;
  testCounts: Record<string, { assigned: number; completed: number }>;
  maxMarksByTestId: Record<string, number | null>;
  applicationIds: string[];
}> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  // Minimal catalog (not full listMetTests) + attempts + marks in one wave.
  const [nav, attemptBundle, questionQuery] = await Promise.all([
    listMetTestsForCenterNav(),
    loadAttemptSnapshots(supabase, institutionId),
    supabase
      .from("admission_met_questions")
      .select("test_id, marks")
      .eq("institution_id", institutionId),
  ]);
  if (questionQuery.error) throw new AppError("INTERNAL_ERROR");
  const tests = nav.tests;
  const maxMarks = new Map<string, number>();
  for (const row of questionQuery.data ?? []) {
    const id = row.test_id as string;
    maxMarks.set(id, (maxMarks.get(id) ?? 0) + Number(row.marks ?? 0));
  }
  const { rows, baseAttempts } = attemptBundle;
  const testById = new Map(tests.map((test) => [test.id, test]));
  const catalog: AssessmentTestSnapshot[] = tests.map((item) => ({
    id: item.id,
    code: item.code,
    title: item.title,
    status: item.status,
    duration_minutes: item.duration_minutes,
    pass_mark: item.pass_mark,
    delivery_mode: item.delivery_mode,
    max_marks: item.delivery_mode === "HTML" ? item.pass_mark : (maxMarks.get(item.id) ?? 0),
  }));
  const testCounts: Record<string, { assigned: number; completed: number }> = {};
  const maxMarksByTestId: Record<string, number | null> = {};
  for (const test of tests) {
    testCounts[test.id] = countsForTest(test.id, baseAttempts);
    maxMarksByTestId[test.id] =
      test.delivery_mode === "HTML" ? null : (maxMarks.get(test.id) ?? 0);
  }
  // Placeholders until hydrateAssessmentCenterApplications runs — Assigned/Results
  // stay pending in the UI until names are merged.
  const attempts = rows.map((row) => {
    const applicationId = row.application_id as string;
    const test = testById.get(row.met_test_id as string);
    const scoreRaw = row.score;
    const maxRaw = row.max_score;
    return {
      id: row.id as string,
      met_test_id: row.met_test_id as string,
      application_id: applicationId,
      status: row.status as string,
      result: (row.result as "PASS" | "FAIL" | null) ?? null,
      score_verification:
        (row.score_verification as AssessmentAttemptSnapshot["score_verification"]) ??
        (row.status === "PENDING_REVIEW" ? "PENDING_REVIEW" : "SERVER"),
      applicant_name: "Applicant",
      application_number: "—",
      programme_name: "—",
      test_title: test?.title ?? "Assessment",
      test_code: test?.code ?? "",
      score: scoreRaw == null || scoreRaw === "" ? null : Number(scoreRaw),
      max_score: maxRaw == null || maxRaw === "" ? null : Number(maxRaw),
    };
  });
  return {
    attempts,
    stats: summarizeAssessmentCenter(catalog, baseAttempts),
    testCounts,
    maxMarksByTestId,
    applicationIds: [...new Set(baseAttempts.map((attempt) => attempt.application_id))],
  };
}

/** Assigned/Results applicant/programme labels — kept off Overview KPI readiness. */
export async function hydrateAssessmentCenterApplications(
  applicationIds: string[],
): Promise<Record<string, { application_number: string; applicant_name: string; programme_name: string }>> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const meta = await hydrateAttemptApplications(
    ctx.session.user.institution_id,
    applicationIds,
  );
  const out: Record<string, { application_number: string; applicant_name: string; programme_name: string }> =
    {};
  for (const [id, value] of meta) out[id] = value;
  return out;
}

export async function probeAssessmentCodesReady(): Promise<boolean> {
  requireConfigured();
  await requireAdmissionsApplicationsWriter();
  try {
    const service = createServiceRoleClient();
    const codeProbe = await service.rpc("admissions_assessment_codes_ready");
    return codeProbe.data === true;
  } catch {
    return false;
  }
}
