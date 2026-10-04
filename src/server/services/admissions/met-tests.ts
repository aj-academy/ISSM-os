import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import type {
  AdmissionMetQuestion,
  AdmissionMetQuestionType,
  AdmissionMetTestDetail,
  AdmissionMetTestListItem,
} from "@/lib/admissions/met-tests";
import { sortMetAnswerKeyByOptions } from "@/lib/admissions/met-runner";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsApplicationsWriter } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";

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
    sort_order: Number(row.sort_order ?? 0),
  };
}

export async function listMetTests(): Promise<AdmissionMetTestListItem[]> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_met_tests")
    .select(
      "id, institution_id, code, title, description, status, duration_minutes, pass_mark, attempts_allowed, available_from, available_until, auto_submit_on_timeout, randomize_questions, created_at, updated_at",
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .neq("status", "ARCHIVED")
    .order("updated_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionMetTestListItem[];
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
    ...(test as AdmissionMetTestListItem),
    questions: (questions ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>)),
  };
}

export async function createMetTest(
  input: {
    code: string;
    title: string;
    description?: string | null;
    durationMinutes?: number;
    passMark?: number;
    attemptsAllowed?: number;
  },
  clientInstitutionId: string,
): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const code = input.code.trim();
  const title = input.title.trim();
  if (!code || !title) {
    throw new AppError("VALIDATION_ERROR", "Code and title are required.");
  }

  const supabase = await createAuthenticatedServerClient();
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
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "A MET test with this code already exists.");
  return row as AdmissionMetTestListItem;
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
  if (input.code !== undefined) patch.code = input.code.trim();
  if (input.title !== undefined) patch.title = input.title.trim();
  if (input.description !== undefined) patch.description = input.description?.trim() || null;
  if (input.durationMinutes !== undefined) patch.duration_minutes = input.durationMinutes;
  if (input.passMark !== undefined) patch.pass_mark = input.passMark;
  if (input.attemptsAllowed !== undefined) patch.attempts_allowed = input.attemptsAllowed;
  if (input.availableFrom !== undefined) patch.available_from = input.availableFrom;
  if (input.availableUntil !== undefined) patch.available_until = input.availableUntil;
  if (input.autoSubmitOnTimeout !== undefined) patch.auto_submit_on_timeout = input.autoSubmitOnTimeout;
  if (input.randomizeQuestions !== undefined) patch.randomize_questions = input.randomizeQuestions;

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .update(patch)
    .eq("id", input.id)
    .eq("institution_id", institutionId)
    .eq("status", "DRAFT")
    .select("*")
    .single();
  if (error) mapWriteError(error, "A MET test with this code already exists.");
  if (!row) throw new AppError("CONFLICT", "Only draft MET tests can be edited.");
  return row as AdmissionMetTestListItem;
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

  const { data: inserted, error } = await supabase
    .from("admission_met_questions")
    .insert(
      questions.map((q, index) => ({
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
        sort_order: q.sort_order ?? index,
      })),
    )
    .select("*");
  if (error) mapWriteError(error, "Unable to save MET questions.");
  return (inserted ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>));
}

export async function publishMetTest(testId: string, clientInstitutionId: string): Promise<AdmissionMetTestListItem> {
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
    throw new AppError("CONFLICT", "Only draft MET tests can be published.");
  }

  const { count, error: countError } = await supabase
    .from("admission_met_questions")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("test_id", testId);
  if (countError) throw new AppError("INTERNAL_ERROR");
  if (!count || count < 1) {
    throw new AppError("VALIDATION_ERROR", "Add at least one question before publishing.");
  }

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .update({ status: "PUBLISHED", updated_by: ctx.session.user.id })
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .eq("status", "DRAFT")
    .select("*")
    .single();
  if (error || !row) throw new AppError("CONFLICT", "Unable to publish MET test.");
  return row as AdmissionMetTestListItem;
}

export async function archiveMetTest(testId: string, clientInstitutionId: string): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: row, error } = await supabase
    .from("admission_met_tests")
    .update({ status: "ARCHIVED", updated_by: ctx.session.user.id })
    .eq("id", testId)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error || !row) throw new AppError("NOT_FOUND", "MET test was not found.");
  return row as AdmissionMetTestListItem;
}

export async function duplicateMetTest(
  testId: string,
  input: { code: string; title?: string },
  clientInstitutionId: string,
): Promise<AdmissionMetTestListItem> {
  requireConfigured();
  const detail = await getMetTestDetail(testId);
  const created = await createMetTest(
    {
      code: input.code,
      title: input.title?.trim() || `${detail.title} (copy)`,
      description: detail.description,
      durationMinutes: detail.duration_minutes,
      passMark: detail.pass_mark,
      attemptsAllowed: detail.attempts_allowed,
    },
    clientInstitutionId,
  );
  if (detail.questions.length > 0) {
    await saveMetQuestions(created.id, detail.questions, clientInstitutionId);
  }
  return created;
}
