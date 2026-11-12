"use server";

import { revalidatePath } from "next/cache";
import {
  questionsReadyToSave,
  type AcademicAssessmentQuestion,
} from "@/lib/academic/assessment-questions";
import {
  ADMIN_ASSESSMENTS_PATH,
  COORDINATOR_ASSESSMENTS_PATH,
  FACULTY_ASSESSMENTS_PATH,
} from "@/lib/academic/assessment-ui";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  listAcademicAssessmentQuestions,
  saveAcademicAssessmentQuestions,
} from "@/server/services/academic-assessments/questions";

export type AcademicAssessmentQuestionsActionResult =
  | { ok: true; message: string; questions: AcademicAssessmentQuestion[]; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function revalidateQuestionPaths(assessmentId: string) {
  revalidatePath(ADMIN_ASSESSMENTS_PATH);
  revalidatePath(COORDINATOR_ASSESSMENTS_PATH);
  revalidatePath(FACULTY_ASSESSMENTS_PATH);
  revalidatePath(`${ADMIN_ASSESSMENTS_PATH}/${assessmentId}`);
  revalidatePath(`${COORDINATOR_ASSESSMENTS_PATH}/${assessmentId}`);
  revalidatePath(`${FACULTY_ASSESSMENTS_PATH}/${assessmentId}`);
  revalidatePath(`/coordinator/assessments/${assessmentId}`);
  revalidatePath(`/faculty/assessments/${assessmentId}`);
}

function fromThrown(error: unknown): AcademicAssessmentQuestionsActionResult {
  if (isAppError(error)) {
    return { ok: false, message: error.safeMessage, fieldErrors: error.fieldErrors };
  }
  const safe = toSafeClientError(error);
  if (safe.code === "INTERNAL_ERROR") {
    logger.error("Academic assessment questions action failed");
  }
  return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
}

export async function listAcademicAssessmentQuestionsAction(
  assessmentId: string,
): Promise<AcademicAssessmentQuestionsActionResult> {
  try {
    const questions = await listAcademicAssessmentQuestions(assessmentId);
    return { ok: true, message: "Questions loaded.", questions, id: assessmentId };
  } catch (error) {
    return fromThrown(error);
  }
}

export async function saveAcademicAssessmentQuestionsAction(
  formData: FormData,
): Promise<AcademicAssessmentQuestionsActionResult> {
  const assessmentId = String(formData.get("assessmentId") ?? formData.get("id") ?? "");
  const questionsJson = String(formData.get("questionsJson") ?? "[]");
  let questions: AcademicAssessmentQuestion[] = [];
  try {
    questions = JSON.parse(questionsJson) as AcademicAssessmentQuestion[];
  } catch {
    return { ok: false, message: "Invalid questions payload." };
  }

  try {
    const ready = questionsReadyToSave(questions);
    if (questions.length > 0 && ready.length === 0) {
      return { ok: false, message: "Each question needs a prompt." };
    }
    const saved = await saveAcademicAssessmentQuestions(assessmentId, ready);
    revalidateQuestionPaths(assessmentId);
    return { ok: true, message: "Questions saved.", questions: saved, id: assessmentId };
  } catch (error) {
    return fromThrown(error);
  }
}
