import type { AssessmentMutationErrorCode } from "@/lib/academic/assessment-service-contract";

export type MappedAssessmentError = {
  code: AssessmentMutationErrorCode;
  message: string;
};

/**
 * Maps PostgREST / Postgres RPC failures to safe AssessmentMutationResult codes.
 * Never exposes SQL, stack traces, or internal function bodies.
 */
export function mapAcademicAssessmentDbError(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
} | null): MappedAssessmentError {
  const raw = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toUpperCase();
  const pgCode = error?.code ?? "";

  if (pgCode === "23505" || raw.includes("ACADEMIC_ASSESSMENTS_ACTIVE_DUPLICATE") || raw.includes("DUPLICATE")) {
    return {
      code: "CONFLICT",
      message: "An active assessment with the same class, type, and start time already exists.",
    };
  }

  if (
    raw.includes("ASSESSMENT_FORBIDDEN") ||
    raw.includes("PERMISSION DENIED") ||
    raw.includes("42501") ||
    pgCode === "42501"
  ) {
    return { code: "FORBIDDEN", message: "You do not have permission to perform this assessment action." };
  }

  if (raw.includes("ASSESSMENT_NOT_FOUND") || pgCode === "PGRST116") {
    return { code: "NOT_FOUND", message: "This assessment could not be found." };
  }

  if (
    raw.includes("ASSESSMENT_INVALID_TRANSITION") ||
    raw.includes("ASSESSMENT_TERMINAL_STATUS") ||
    raw.includes("ASSESSMENT_SCOPE_IMMUTABLE") ||
    raw.includes("ASSESSMENT_STUDENT_VISIBLE_AT_IMMUTABLE")
  ) {
    return {
      code: "CONFLICT",
      message: "This assessment changed. Refresh the page and try again with the current status.",
    };
  }

  if (
    raw.includes("ASSESSMENT_VALIDATION") ||
    raw.includes("ASSESSMENT_PROGRAMME") ||
    raw.includes("ASSESSMENT_BATCH") ||
    raw.includes("ASSESSMENT_SEMESTER") ||
    raw.includes("ASSESSMENT_SECTION") ||
    raw.includes("ASSESSMENT_SUBJECT") ||
    raw.includes("CHECK CONSTRAINT") ||
    raw.includes("22P02")
  ) {
    return {
      code: "VALIDATION_ERROR",
      message: "Please check the assessment details and try again.",
    };
  }

  return {
    code: "VALIDATION_ERROR",
    message: "The assessment could not be saved. Please try again.",
  };
}
