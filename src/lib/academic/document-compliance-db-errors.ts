export type AcademicComplianceMutationErrorCode =
  | "COMPLIANCE_UNAVAILABLE"
  | "COMPLIANCE_FORBIDDEN"
  | "COMPLIANCE_NOT_FOUND"
  | "COMPLIANCE_VALIDATION"
  | "COMPLIANCE_CONFLICT";

export type AcademicComplianceMutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: AcademicComplianceMutationErrorCode; message: string };

export function mapAcademicComplianceDbError(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
} | null): Extract<AcademicComplianceMutationResult<unknown>, { ok: false }> {
  const raw = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toUpperCase();
  const pgCode = error?.code ?? "";

  if (
    raw.includes("COMPLIANCE_FORBIDDEN") ||
    raw.includes("DOCUMENTS_FORBIDDEN") ||
    raw.includes("PERMISSION DENIED") ||
    pgCode === "42501"
  ) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "You do not have permission to perform this compliance action.",
    };
  }
  if (
    raw.includes("COMPLIANCE_CONFLICT") ||
    raw.includes("VERSION") ||
    raw.includes("CONCURRENT") ||
    pgCode === "40001" ||
    pgCode === "23505"
  ) {
    return {
      ok: false,
      code: "COMPLIANCE_CONFLICT",
      message: "This submission changed. Refresh and try again.",
    };
  }
  if (raw.includes("COMPLIANCE_NOT_FOUND") || raw.includes("NOT_FOUND") || pgCode === "PGRST116") {
    return {
      ok: false,
      code: "COMPLIANCE_NOT_FOUND",
      message: "This compliance record could not be found.",
    };
  }
  if (
    raw.includes("COMPLIANCE_VALIDATION") ||
    raw.includes("DOCUMENTS_VALIDATION") ||
    raw.includes("INVALID")
  ) {
    return {
      ok: false,
      code: "COMPLIANCE_VALIDATION",
      message: "Compliance details are invalid. Check the form and try again.",
    };
  }
  return {
    ok: false,
    code: "COMPLIANCE_UNAVAILABLE",
    message: "Document compliance could not be updated. Try again.",
  };
}
