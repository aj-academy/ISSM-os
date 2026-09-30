import type {
  AcademicDocumentAccessRole,
  AcademicDocumentListFilters,
  AcademicDocumentMetadata,
  AcademicDocumentUploadInput,
} from "@/types/academic-documents";

export type AcademicDocumentsPersistence = "READY" | "UNAVAILABLE" | "NOT_CONFIGURED";

export type AcademicDocumentsMutationErrorCode =
  | "DOCUMENTS_UNAVAILABLE"
  | "DOCUMENTS_FORBIDDEN"
  | "DOCUMENTS_NOT_FOUND"
  | "DOCUMENTS_VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR";

export type AcademicDocumentsMutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: AcademicDocumentsMutationErrorCode; message: string };

export type AcademicDocumentsListResult = {
  persistence: AcademicDocumentsPersistence;
  items: AcademicDocumentMetadata[];
  message: string | null;
};

export type AcademicDocumentsService = {
  persistence(): AcademicDocumentsPersistence;
  listDocuments(
    role: AcademicDocumentAccessRole,
    filters?: AcademicDocumentListFilters,
  ): Promise<AcademicDocumentsListResult>;
  getDocument(
    role: AcademicDocumentAccessRole,
    documentId: string,
  ): Promise<AcademicDocumentsMutationResult<AcademicDocumentMetadata>>;
  prepareUpload(
    role: AcademicDocumentAccessRole,
    input: AcademicDocumentUploadInput,
  ): Promise<AcademicDocumentsMutationResult<{ uploadToken: string }>>;
  archiveDocument(
    role: AcademicDocumentAccessRole,
    documentId: string,
  ): Promise<AcademicDocumentsMutationResult<AcademicDocumentMetadata>>;
  getDownloadUrl(
    role: AcademicDocumentAccessRole,
    documentId: string,
  ): Promise<AcademicDocumentsMutationResult<{ url: string; expiresInSeconds: number }>>;
};

export const ACADEMIC_DOCUMENTS_DEFERRED_MESSAGE =
  "Academic Documents storage is not configured yet. Persistence will be enabled after the shared database baseline is clean.";

/** Intended app-level capabilities — DB/storage RLS remains the future authority. */
export function canListAcademicDocuments(role: AcademicDocumentAccessRole) {
  return (
    role === "ACADEMIC_ADMIN" ||
    role === "FACULTY_COORDINATOR" ||
    role === "FACULTY" ||
    role === "STUDENT"
  );
}

export function canUploadAcademicDocuments(role: AcademicDocumentAccessRole) {
  return role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR" || role === "FACULTY" || role === "STUDENT";
}

export function canArchiveAcademicDocuments(role: AcademicDocumentAccessRole) {
  return role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR" || role === "FACULTY";
}

export function canDownloadAcademicDocuments(role: AcademicDocumentAccessRole) {
  return canListAcademicDocuments(role);
}
