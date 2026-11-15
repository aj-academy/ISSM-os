"use server";

import { revalidatePath } from "next/cache";
import { isLocalDemoRecordId } from "@/lib/academic/local-demo";
import { isMarksDemoId } from "@/lib/academic/marks-demo-fixtures";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { MarksMutationResult } from "@/lib/academic/marks-service-contract";
import {
  ADMIN_MARKS_PATH,
  COORDINATOR_MARKS_PATH,
  FACULTY_MARKS_PATH,
} from "@/lib/academic/marks-ui";
import {
  lockAcademicAssessmentMarksSchema,
  publishAcademicAssessmentResultsSchema,
  requestAcademicAssessmentMarksCorrectionSchema,
  reviewAcademicAssessmentMarksCorrectionSchema,
  saveAcademicAssessmentMarksDraftSchema,
  submitAcademicAssessmentMarksSchema,
} from "@/lib/validation/academic-marks";
import {
  lockMarks,
  publishMarks,
  requestMarksCorrection,
  reviewMarksCorrection,
  saveMarksDraft,
  submitMarks,
} from "@/server/services/academic-marks/service";

const REVALIDATE_PATHS = [
  ADMIN_MARKS_PATH,
  COORDINATOR_MARKS_PATH,
  FACULTY_MARKS_PATH,
  "/coordinator/marks",
  "/faculty/marks",
];

function revalidateMarksPaths(assessmentId?: string) {
  for (const path of REVALIDATE_PATHS) {
    revalidatePath(path);
  }
  if (assessmentId) {
    revalidatePath(`${ADMIN_MARKS_PATH}/${assessmentId}`);
    revalidatePath(`${COORDINATOR_MARKS_PATH}/${assessmentId}`);
    revalidatePath(`${FACULTY_MARKS_PATH}/${assessmentId}`);
    revalidatePath(`/coordinator/marks/${assessmentId}`);
    revalidatePath(`/faculty/marks/${assessmentId}`);
  }
}

function fromThrown(error: unknown): MarksMutationResult<never> {
  if (isAppError(error)) {
    return {
      ok: false,
      code:
        error.code === "FORBIDDEN"
          ? "FORBIDDEN"
          : error.code === "NOT_FOUND"
            ? "NOT_FOUND"
            : error.code === "CONFLICT"
              ? "CONFLICT"
              : "VALIDATION_ERROR",
      message: error.safeMessage,
    };
  }
  const safe = toSafeClientError(error);
  if (safe.code === "INTERNAL_ERROR") {
    logger.error("Marks action failed");
  }
  return {
    ok: false,
    code: "VALIDATION_ERROR",
    message: safe.message,
  };
}

function rejectDemoMutation(): MarksMutationResult<never> {
  return {
    ok: false,
    code: "VALIDATION_ERROR",
    message: "Demo rows are display-only. Marks mutations are blocked in local preview.",
  };
}

async function runMutation<T>(
  assessmentId: string | undefined,
  work: () => Promise<MarksMutationResult<T>>,
): Promise<MarksMutationResult<T>> {
  if (isLocalDemoRecordId(assessmentId) || isMarksDemoId(assessmentId)) {
    return rejectDemoMutation();
  }
  try {
    const result = await work();
    if (result.ok) {
      revalidateMarksPaths(assessmentId);
    }
    return result;
  } catch (error) {
    return fromThrown(error);
  }
}

export async function saveAcademicAssessmentMarksDraftAction(input: unknown) {
  const parsed = saveAcademicAssessmentMarksDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      code: "VALIDATION_ERROR" as const,
      message: "Please check the marks entries and try again.",
    };
  }
  return runMutation(parsed.data.assessmentId, () =>
    saveMarksDraft(parsed.data.assessmentId, parsed.data.entries),
  );
}

export async function submitAcademicAssessmentMarksAction(input: unknown) {
  const parsed = submitAcademicAssessmentMarksSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      code: "VALIDATION_ERROR" as const,
      message: "Invalid assessment.",
    };
  }
  return runMutation(parsed.data.assessmentId, () => submitMarks(parsed.data.assessmentId));
}

export async function lockAcademicAssessmentMarksAction(input: unknown) {
  const parsed = lockAcademicAssessmentMarksSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      code: "VALIDATION_ERROR" as const,
      message: "Invalid assessment.",
    };
  }
  return runMutation(parsed.data.assessmentId, () => lockMarks(parsed.data.assessmentId));
}

export async function publishAcademicAssessmentResultsAction(input: unknown) {
  const parsed = publishAcademicAssessmentResultsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      code: "VALIDATION_ERROR" as const,
      message: "Invalid assessment.",
    };
  }
  return runMutation(parsed.data.assessmentId, () => publishMarks(parsed.data.assessmentId));
}

export async function requestAcademicAssessmentMarksCorrectionAction(input: unknown) {
  const parsed = requestAcademicAssessmentMarksCorrectionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      code: "VALIDATION_ERROR" as const,
      message: "Enter a correction reason of at least 3 characters.",
    };
  }
  return runMutation(parsed.data.assessmentId, () =>
    requestMarksCorrection(parsed.data.assessmentId, parsed.data.reason),
  );
}

export async function reviewAcademicAssessmentMarksCorrectionAction(input: unknown) {
  const parsed = reviewAcademicAssessmentMarksCorrectionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      code: "VALIDATION_ERROR" as const,
      message: "Select Approve or Reject.",
    };
  }
  const result = await runMutation(undefined, () =>
    reviewMarksCorrection(parsed.data.requestId, parsed.data.decision, parsed.data.reviewNote),
  );
  if (result.ok) {
    revalidateMarksPaths(result.data.assessment_id);
  }
  return result;
}
