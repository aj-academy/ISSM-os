import type { MarksMutationResult } from "@/lib/academic/marks-service-contract";

type Mapped = Extract<MarksMutationResult<unknown>, { ok: false }>;

/**
 * Maps PostgREST / Postgres Marks RPC failures to safe client codes.
 * Never exposes SQL or internal function bodies.
 */
export function mapAcademicMarksDbError(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
} | null): Mapped {
  const raw = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toUpperCase();
  const pgCode = error?.code ?? "";

  if (
    raw.includes("MARKS_FORBIDDEN") ||
    raw.includes("ASSESSMENT_FORBIDDEN") ||
    raw.includes("PERMISSION DENIED") ||
    pgCode === "42501"
  ) {
    return {
      ok: false,
      code: "MARKS_FORBIDDEN",
      message: "You do not have permission to perform this marks action.",
    };
  }

  if (raw.includes("MARKS_ASSESSMENT_NOT_FOUND") || raw.includes("MARKS_CORRECTION_NOT_FOUND") || pgCode === "PGRST116") {
    return {
      ok: false,
      code: "MARKS_ASSESSMENT_NOT_FOUND",
      message: "This assessment or correction request could not be found.",
    };
  }

  if (raw.includes("MARKS_ASSESSMENT_NOT_COMPLETED")) {
    return {
      ok: false,
      code: "MARKS_ASSESSMENT_NOT_COMPLETED",
      message: "Marks can only be entered after the assessment is completed.",
    };
  }

  if (raw.includes("MARKS_INVALID_TRANSITION") || raw.includes("MARKS_CORRECTION_PENDING")) {
    return {
      ok: false,
      code: "MARKS_INVALID_TRANSITION",
      message: "Marks workflow changed. Refresh the page and try again.",
    };
  }

  if (raw.includes("MARKS_EMPTY_ROSTER")) {
    return {
      ok: false,
      code: "MARKS_EMPTY_ROSTER",
      message: "No eligible students are enrolled for this assessment class.",
    };
  }

  if (raw.includes("MARKS_STUDENT_NOT_IN_ROSTER")) {
    return {
      ok: false,
      code: "MARKS_STUDENT_NOT_IN_ROSTER",
      message: "One or more students are not on this assessment marks roster.",
    };
  }

  if (raw.includes("MARKS_NOT_FULLY_EVALUATED")) {
    return {
      ok: false,
      code: "MARKS_NOT_FULLY_EVALUATED",
      message: "Every student must be evaluated before marks can be submitted.",
    };
  }

  if (raw.includes("MARKS_VALIDATION") || raw.includes("CHECK CONSTRAINT") || pgCode === "22P02") {
    return {
      ok: false,
      code: "MARKS_VALIDATION",
      message: "Please check marks values and entry statuses, then try again.",
    };
  }

  return {
    ok: false,
    code: "MARKS_VALIDATION",
    message: "Marks could not be saved. Please try again.",
  };
}
