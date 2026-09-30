"use server";

import { revalidatePath } from "next/cache";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type {
  AssessmentFormSubmitHandler,
  AssessmentMutationResult,
} from "@/lib/academic/assessment-service-contract";
import {
  ADMIN_ASSESSMENTS_PATH,
  COORDINATOR_ASSESSMENTS_PATH,
  FACULTY_ASSESSMENTS_PATH,
} from "@/lib/academic/assessment-ui";
import { STUDENT_ASSESSMENTS_PATH } from "@/lib/academic/assessment-student";
import {
  ADMIN_ASSESSMENT_REPORTS_PATH,
  COORDINATOR_ASSESSMENT_REPORTS_PATH,
  FACULTY_ASSESSMENT_REPORTS_PATH,
} from "@/lib/academic/assessment-reports";
import {
  getAcademicAssessmentService,
  getFacultyAssessmentService,
} from "@/server/services/academic-assessments/service";
import type {
  CancelAcademicAssessmentInput,
  RescheduleAcademicAssessmentInput,
} from "@/lib/validation/academic-assessments";

const REVALIDATE_PATHS = [
  ADMIN_ASSESSMENTS_PATH,
  COORDINATOR_ASSESSMENTS_PATH,
  FACULTY_ASSESSMENTS_PATH,
  STUDENT_ASSESSMENTS_PATH,
  "/coordinator/assessments",
  "/faculty/assessments",
  "/student/assessments",
  ADMIN_ASSESSMENT_REPORTS_PATH,
  COORDINATOR_ASSESSMENT_REPORTS_PATH,
  FACULTY_ASSESSMENT_REPORTS_PATH,
  "/coordinator/assessments/reports",
  "/faculty/assessments/reports",
];

function revalidateAssessmentPaths(id?: string) {
  for (const path of REVALIDATE_PATHS) {
    revalidatePath(path);
  }
  if (id) {
    revalidatePath(`${ADMIN_ASSESSMENTS_PATH}/${id}`);
    revalidatePath(`${COORDINATOR_ASSESSMENTS_PATH}/${id}`);
    revalidatePath(`${FACULTY_ASSESSMENTS_PATH}/${id}`);
    revalidatePath(`/coordinator/assessments/${id}`);
    revalidatePath(`/faculty/assessments/${id}`);
    revalidatePath(`/student/assessments/${id}`);
  }
}

function fromThrown(error: unknown): AssessmentMutationResult {
  if (isAppError(error)) {
    const code =
      error.code === "FORBIDDEN" ||
      error.code === "NOT_FOUND" ||
      error.code === "CONFLICT" ||
      error.code === "VALIDATION_ERROR"
        ? error.code
        : "VALIDATION_ERROR";
    return {
      ok: false,
      code,
      message: error.safeMessage,
      fieldErrors: error.fieldErrors,
    };
  }
  const safe = toSafeClientError(error);
  if (safe.code === "INTERNAL_ERROR") {
    logger.error("Assessment action failed");
  }
  return {
    ok: false,
    code:
      safe.code === "FORBIDDEN" ||
      safe.code === "NOT_FOUND" ||
      safe.code === "CONFLICT" ||
      safe.code === "VALIDATION_ERROR"
        ? safe.code
        : "VALIDATION_ERROR",
    message: safe.message,
    fieldErrors: safe.fieldErrors,
  };
}

async function runMutation(
  work: () => Promise<AssessmentMutationResult>,
): Promise<AssessmentMutationResult> {
  try {
    const result = await work();
    if (result.ok) {
      revalidateAssessmentPaths(result.id);
    }
    return result;
  } catch (error) {
    return fromThrown(error);
  }
}

export const submitAcademicAssessmentFormAction: AssessmentFormSubmitHandler = async (request) => {
  const service = getAcademicAssessmentService();
  if (request.mode === "create") {
    return runMutation(() => service.createAssessment(request.input));
  }
  return runMutation(() => service.updateAssessmentDraft(request.input));
};

export const submitFacultyAssessmentFormAction: AssessmentFormSubmitHandler = async (request) => {
  const service = getFacultyAssessmentService();
  if (request.mode === "create") {
    return runMutation(() => service.createAssessment(request.input));
  }
  return runMutation(() => service.updateAssessmentDraft(request.input));
};

export async function scheduleAcademicAssessmentAction(input: { id: string }) {
  return runMutation(() => getAcademicAssessmentService().scheduleAssessment(input));
}

export async function rescheduleAcademicAssessmentAction(input: RescheduleAcademicAssessmentInput) {
  return runMutation(() => getAcademicAssessmentService().rescheduleAssessment(input));
}

export async function completeAcademicAssessmentAction(input: { id: string }) {
  return runMutation(() => getAcademicAssessmentService().completeAssessment(input));
}

export async function cancelAcademicAssessmentAction(input: CancelAcademicAssessmentInput) {
  return runMutation(() => getAcademicAssessmentService().cancelAssessment(input));
}

export async function scheduleFacultyAssessmentAction(input: { id: string }) {
  return runMutation(() => getFacultyAssessmentService().scheduleAssessment(input));
}

export async function rescheduleFacultyAssessmentAction(input: RescheduleAcademicAssessmentInput) {
  return runMutation(() => getFacultyAssessmentService().rescheduleAssessment(input));
}

export async function completeFacultyAssessmentAction(input: { id: string }) {
  return runMutation(() => getFacultyAssessmentService().completeAssessment(input));
}
