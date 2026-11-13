import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isLocalDemoPreviewEnabled } from "@/lib/academic/local-demo";
import {
  validateAcademicAssessmentQuestionPayload,
  type AcademicAssessmentQuestion,
  type AcademicAssessmentQuestionType,
} from "@/lib/academic/assessment-questions";
import { assessmentCivilDateFromInstant } from "@/lib/academic/assessment-schedule";
import { AppError } from "@/lib/errors/app-error";
import {
  authorizeAcademicAssessmentAction,
  resolveAssessmentTimeZone,
} from "@/server/authz/assessment-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { requireActiveUser } from "@/server/authz/require-user";
import { getAcademicAssessmentService } from "@/server/services/academic-assessments/service";

const LOCAL_DEMO_DIR = path.join(process.cwd(), "data", "local-demo");
const LOCAL_DEMO_FILE = path.join(LOCAL_DEMO_DIR, "academic-assessment-questions.json");

type LocalDemoDelivery = {
  googleFormUrl?: string | null;
  pdfFileName?: string | null;
};

type LocalDemoStore = {
  byAssessmentId: Record<
    string,
    {
      institutionId: string;
      questions: AcademicAssessmentQuestion[];
      updatedAt: string;
      delivery?: LocalDemoDelivery;
    }
  >;
};

function isMissingQuestionsTable(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  return (
    error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    /relation .*academic_assessment_questions.* does not exist/i.test(message) ||
    /could not find the table/i.test(message) ||
    /schema cache/i.test(message)
  );
}

function mapQuestionRow(row: Record<string, unknown>): AcademicAssessmentQuestion {
  return {
    id: typeof row.id === "string" ? row.id : undefined,
    question_type: row.question_type as AcademicAssessmentQuestionType,
    prompt: String(row.prompt ?? ""),
    options: Array.isArray(row.options) ? row.options : [],
    correct_answer: Array.isArray(row.correct_answer) ? row.correct_answer : [],
    marks: typeof row.marks === "number" ? row.marks : Number(row.marks ?? 1),
    negative_marks:
      typeof row.negative_marks === "number" ? row.negative_marks : Number(row.negative_marks ?? 0),
    explanation: (row.explanation as string | null | undefined) ?? null,
    section_label: (row.section_label as string | null | undefined) ?? null,
    difficulty: (row.difficulty as string | null | undefined) ?? null,
    sort_order: typeof row.sort_order === "number" ? row.sort_order : Number(row.sort_order ?? 0),
  };
}

async function readLocalDemoStore(): Promise<LocalDemoStore> {
  try {
    const raw = await readFile(LOCAL_DEMO_FILE, "utf8");
    const parsed = JSON.parse(raw) as LocalDemoStore;
    if (!parsed || typeof parsed !== "object" || !parsed.byAssessmentId) {
      return { byAssessmentId: {} };
    }
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      return { byAssessmentId: {} };
    }
    throw new AppError("INTERNAL_ERROR", "Local demo questions could not be read.");
  }
}

async function writeLocalDemoStore(store: LocalDemoStore) {
  if (!isLocalDemoPreviewEnabled()) {
    throw new AppError("FORBIDDEN", "Local demo question storage is not enabled.");
  }
  await mkdir(LOCAL_DEMO_DIR, { recursive: true });
  await writeFile(LOCAL_DEMO_FILE, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

async function authorizeAssessmentAccess(
  assessmentId: string,
  action: "UPDATE_DRAFT" | "CREATE",
) {
  const detail = await getAcademicAssessmentService().getAssessment(assessmentId);
  const assessment = detail.assessment;
  if (!assessment) {
    throw new AppError("NOT_FOUND", "This assessment could not be found.");
  }
  const session = await requireActiveUser();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access to this assessment.");
  }
  const timeZone = await resolveAssessmentTimeZone(institutionId);
  await authorizeAcademicAssessmentAction({
    action,
    scope: {
      programmeId: assessment.programmeId,
      batchId: assessment.batchId,
      semesterId: assessment.semesterId,
      sectionId: assessment.sectionId,
      subjectId: assessment.subjectId,
    },
    onDate: assessmentCivilDateFromInstant(assessment.startsAt, timeZone),
  });
  return { assessment, institutionId };
}

export async function listAcademicAssessmentQuestions(
  assessmentId: string,
): Promise<AcademicAssessmentQuestion[]> {
  const { assessment, institutionId } = await authorizeAssessmentAccess(assessmentId, "UPDATE_DRAFT");
  void assessment;

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_assessment_questions")
    .select("*")
    .eq("assessment_id", assessmentId)
    .eq("institution_id", institutionId)
    .order("sort_order", { ascending: true });

  if (!error) {
    return (data ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>));
  }

  if (!isMissingQuestionsTable(error)) {
    throw new AppError("INTERNAL_ERROR", "Assessment questions could not be loaded.");
  }

  if (!isLocalDemoPreviewEnabled()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Assessment questions are not available on this database yet.",
    );
  }

  const store = await readLocalDemoStore();
  const entry = store.byAssessmentId[assessmentId];
  if (!entry || entry.institutionId !== institutionId) return [];
  return entry.questions;
}

export async function saveAcademicAssessmentQuestions(
  assessmentId: string,
  questions: AcademicAssessmentQuestion[],
): Promise<AcademicAssessmentQuestion[]> {
  const { assessment, institutionId } = await authorizeAssessmentAccess(assessmentId, "UPDATE_DRAFT");
  if (assessment.status !== "DRAFT") {
    throw new AppError("CONFLICT", "Only draft assessments can edit questions.");
  }

  const validated = validateAcademicAssessmentQuestionPayload(questions);
  if (!validated.ok) {
    throw new AppError("VALIDATION_ERROR", validated.message);
  }
  const ready = validated.questions.map((q, index) => ({ ...q, sort_order: index }));

  const supabase = await createAuthenticatedServerClient();
  const { error: deleteError } = await supabase
    .from("academic_assessment_questions")
    .delete()
    .eq("assessment_id", assessmentId)
    .eq("institution_id", institutionId);

  if (!deleteError) {
    if (ready.length === 0) return [];
    const rows = ready.map((q, index) => ({
      institution_id: institutionId,
      assessment_id: assessmentId,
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
    }));
    const { data, error: insertError } = await supabase
      .from("academic_assessment_questions")
      .insert(rows)
      .select("*");
    if (insertError) {
      throw new AppError("INTERNAL_ERROR", "Unable to save assessment questions.");
    }
    return (data ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>));
  }

  if (!isMissingQuestionsTable(deleteError)) {
    throw new AppError("INTERNAL_ERROR", "Unable to save assessment questions.");
  }

  if (!isLocalDemoPreviewEnabled()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Assessment questions are not available on this database yet.",
    );
  }

  const store = await readLocalDemoStore();
  store.byAssessmentId[assessmentId] = {
    institutionId,
    questions: ready,
    delivery: store.byAssessmentId[assessmentId]?.delivery,
    updatedAt: new Date().toISOString(),
  };
  await writeLocalDemoStore(store);
  return ready;
}

/** Local-preview only. Never writes Supabase. Google Forms clicks are not scores. */
export async function saveLocalDemoAssessmentDelivery(
  assessmentId: string,
  delivery: LocalDemoDelivery,
) {
  if (!isLocalDemoPreviewEnabled()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Google Forms and PDF paper references are kept in local preview only. This database has no delivery columns yet.",
    );
  }
  const { institutionId } = await authorizeAssessmentAccess(assessmentId, "UPDATE_DRAFT");
  const store = await readLocalDemoStore();
  const current = store.byAssessmentId[assessmentId];
  store.byAssessmentId[assessmentId] = {
    institutionId,
    questions: current?.institutionId === institutionId ? current.questions : [],
    delivery,
    updatedAt: new Date().toISOString(),
  };
  await writeLocalDemoStore(store);
  return delivery;
}

export async function readLocalDemoAssessmentDelivery(assessmentId: string) {
  if (!isLocalDemoPreviewEnabled()) return null;
  const store = await readLocalDemoStore();
  return store.byAssessmentId[assessmentId]?.delivery ?? null;
}
