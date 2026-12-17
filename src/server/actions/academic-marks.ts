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
import {
  createOrReuseMarksRegisterAndSaveDraft,
  listFacultyMarksRegisterScopes,
  loadFacultyMarksRegisterRoster,
} from "@/server/services/academic-marks/register";
import { ACADEMIC_ASSESSMENT_TYPES, type AcademicAssessmentType } from "@/types/academic-assessments";
import type { AcademicMarkEntryStatus } from "@/types/academic-marks";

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

export async function loadFacultyMarksRegisterScopesAction() {
  try {
    const scopes = await listFacultyMarksRegisterScopes();
    return { ok: true as const, scopes };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message, scopes: [] };
  }
}

export async function loadFacultyMarksRegisterRosterAction(assignmentId: string) {
  try {
    const data = await loadFacultyMarksRegisterRoster(assignmentId);
    return { ok: true as const, ...data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message, scope: null, students: [] };
  }
}

export async function createStandaloneMarksRegisterAction(input: {
  assignmentId: string;
  title: string;
  assessmentType: string;
  maximumMarks: number;
  entries: Array<{
    studentProfileId: string;
    entryStatus: AcademicMarkEntryStatus;
    marksObtained: number | null;
    remarks: string | null;
  }>;
}) {
  try {
    if (!(ACADEMIC_ASSESSMENT_TYPES as readonly string[]).includes(input.assessmentType)) {
      return { ok: false as const, message: "Select a valid marks category." };
    }
    const res = await createOrReuseMarksRegisterAndSaveDraft({
      assignmentId: input.assignmentId,
      title: input.title,
      assessmentType: input.assessmentType as AcademicAssessmentType,
      maximumMarks: input.maximumMarks,
      entries: input.entries,
    });
    revalidateMarksPaths(res.assessmentId);
    return { ok: true as const, assessmentId: res.assessmentId, reused: res.reused };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}
