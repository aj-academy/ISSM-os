import type { AcademicDocumentsMutationResult } from "@/lib/academic/documents-service-contract";

type Mapped = Extract<AcademicDocumentsMutationResult<unknown>, { ok: false }>;

export function mapAcademicDocumentsDbError(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
} | null): Mapped {
  const raw = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toUpperCase();
  const pgCode = error?.code ?? "";

  if (raw.includes("DOCUMENTS_FORBIDDEN") || raw.includes("PERMISSION DENIED") || pgCode === "42501") {
    return {
      ok: false,
      code: "DOCUMENTS_FORBIDDEN",
      message: "You do not have permission to perform this documents action.",
    };
  }
  if (raw.includes("DOCUMENTS_NOT_FOUND") || pgCode === "PGRST116") {
    return {
      ok: false,
      code: "DOCUMENTS_NOT_FOUND",
      message: "This document could not be found.",
    };
  }
  if (raw.includes("DOCUMENTS_VALIDATION") || raw.includes("DOCUMENTS_INVALID")) {
    return {
      ok: false,
      code: "DOCUMENTS_VALIDATION",
      message: "Document details are invalid. Check the file and metadata.",
    };
  }
  return {
    ok: false,
    code: "DOCUMENTS_UNAVAILABLE",
    message: "Documents could not be updated. Try again.",
  };
}
