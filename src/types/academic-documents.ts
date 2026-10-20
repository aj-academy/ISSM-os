/**
 * Academic Documents domain contracts (code-only foundation).
 * Persistence/storage policies are deferred until the shared migration baseline is clean.
 */

export const ACADEMIC_DOCUMENT_OWNER_TYPES = ["STUDENT", "FACULTY"] as const;
export type AcademicDocumentOwnerType = (typeof ACADEMIC_DOCUMENT_OWNER_TYPES)[number];

export const ACADEMIC_DOCUMENT_CATEGORIES = [
  "STUDENT_CERTIFICATE",
  "STUDENT_ACADEMIC_RECORD",
  "STUDENT_SUPPORTING_FILE",
  "STUDENT_INSTITUTIONAL",
  "FACULTY_TRAINING_MATERIAL",
  "FACULTY_ACADEMIC_RECORD",
  "FACULTY_SUPPORTING_FILE",
] as const;
export type AcademicDocumentCategory = (typeof ACADEMIC_DOCUMENT_CATEGORIES)[number];

export const ACADEMIC_DOCUMENT_CATEGORY_LABELS: Record<AcademicDocumentCategory, string> = {
  STUDENT_CERTIFICATE: "Academic certificate",
  STUDENT_ACADEMIC_RECORD: "Academic record",
  STUDENT_SUPPORTING_FILE: "Assignment / project supporting file",
  STUDENT_INSTITUTIONAL: "Institutional academic document",
  FACULTY_TRAINING_MATERIAL: "Training / teaching material",
  FACULTY_ACADEMIC_RECORD: "Faculty academic record",
  FACULTY_SUPPORTING_FILE: "Supporting document",
};

/** v1 lifecycle — no admissions-style verification states. */
export const ACADEMIC_DOCUMENT_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type AcademicDocumentStatus = (typeof ACADEMIC_DOCUMENT_STATUSES)[number];

export const ACADEMIC_DOCUMENT_STATUS_LABELS: Record<AcademicDocumentStatus, string> = {
  ACTIVE: "Active",
  ARCHIVED: "Archived",
};

export const ACADEMIC_DOCUMENT_ACCESS_ROLES = [
  "ACADEMIC_ADMIN",
  "FACULTY_COORDINATOR",
  "FACULTY",
  "STUDENT",
] as const;
export type AcademicDocumentAccessRole = (typeof ACADEMIC_DOCUMENT_ACCESS_ROLES)[number];

export const ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
] as const;
export type AcademicDocumentAllowedMime = (typeof ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES)[number];

export const ACADEMIC_DOCUMENTS_MIME_EXTENSIONS: Record<AcademicDocumentAllowedMime, readonly string[]> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
};

export const ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB = 5;
export const ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES =
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB * 1024 * 1024;

/** Private Supabase Storage bucket for Academic Documents (not admission-documents). */
export const ACADEMIC_DOCUMENTS_BUCKET = "academic-documents";

export const ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS = 120;

export type AcademicDocumentMetadata = {
  id: string;
  institutionId: string;
  ownerType: AcademicDocumentOwnerType;
  ownerProfileId: string;
  category: AcademicDocumentCategory;
  status: AcademicDocumentStatus;
  title: string;
  description: string | null;
  fileName: string;
  mimeType: AcademicDocumentAllowedMime;
  byteSize: number;
  createdAt: string;
  createdBy: string;
  archivedAt: string | null;
};

export type AcademicDocumentUploadInput = {
  ownerType: AcademicDocumentOwnerType;
  ownerProfileId: string;
  category: AcademicDocumentCategory;
  title: string;
  description?: string | null;
  fileName: string;
  mimeType: string;
  byteSize: number;
};

export type AcademicDocumentListFilters = {
  ownerType?: AcademicDocumentOwnerType;
  ownerProfileId?: string;
  category?: AcademicDocumentCategory;
  status?: AcademicDocumentStatus;
  q?: string;
  page?: number;
  pageSize?: number;
};
