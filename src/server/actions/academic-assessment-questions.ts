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
  saveLocalDemoAssessmentDelivery,
} from "@/server/services/academic-assessments/questions";
import { validateGoogleFormsUrl } from "@/lib/academic/assessment-question-import";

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

export async function saveAcademicAssessmentDeliveryAction(input: {
  assessmentId: string;
  googleFormUrl?: string;
  pdfFileName?: string;
}): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  try {
    let googleFormUrl: string | null = null;
    if (input.googleFormUrl?.trim()) {
      const checked = validateGoogleFormsUrl(input.googleFormUrl);
      if (!checked.ok) return { ok: false, message: checked.message };
      googleFormUrl = checked.url;
    }
    const pdfFileName = input.pdfFileName?.trim() || null;
    if (pdfFileName && !pdfFileName.toLowerCase().endsWith(".pdf")) {
      return { ok: false, message: "Question papers must be PDF files." };
    }
    await saveLocalDemoAssessmentDelivery(input.assessmentId, { googleFormUrl, pdfFileName });
    revalidateQuestionPaths(input.assessmentId);
    return {
      ok: true,
      message: googleFormUrl
        ? "Google Form link saved for local preview. Opening it is not a completed attempt."
        : "PDF paper reference saved for local preview. PDFs are not auto-graded.",
    };
  } catch (error) {
    const failed = fromThrown(error);
    return { ok: false, message: failed.message };
  }
}
