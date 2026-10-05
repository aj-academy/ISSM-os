/**
 * Public form FILE_UPLOAD policy (pure).
 */
import { ADMISSION_UPLOAD_ALLOWED_MIME_TYPES } from "@/lib/admissions/document-file-policy";

export const FORM_UPLOAD_MAX_FILE_MB = 5;
export const FORM_UPLOAD_MAX_FILE_BYTES = FORM_UPLOAD_MAX_FILE_MB * 1024 * 1024;
/** Total bytes accepted across all FILE_UPLOAD answers in one submission. */
export const FORM_UPLOAD_MAX_TOTAL_BYTES = 10 * 1024 * 1024;
export const FORM_UPLOAD_MAX_FILES = 6;
export const FORM_UPLOAD_ALLOWED_MIME_TYPES = ADMISSION_UPLOAD_ALLOWED_MIME_TYPES;
export const FORM_UPLOAD_ACCEPT = ".pdf,.jpg,.jpeg,.png";

/** Prefix on `mapping_key` linking an upload to an admissions document type code. */
export const FORM_DOCUMENT_MAPPING_PREFIX = "DOCUMENT:";

/** `DOCUMENT:AADHAAR` → `AADHAAR`; anything else → null. */
export function documentTypeCodeFromMappingKey(mappingKey: string | null | undefined) {
  const key = (mappingKey ?? "").trim();
  if (!key.toUpperCase().startsWith(FORM_DOCUMENT_MAPPING_PREFIX)) return null;
  const code = key.slice(FORM_DOCUMENT_MAPPING_PREFIX.length).trim();
  return code || null;
}

/** JSON stored in `admission_form_answers.value_json` for a FILE_UPLOAD question. */
export type FormUploadAnswer = {
  kind: "FILE_UPLOAD";
  storage_bucket: string;
  storage_path: string;
  original_file_name: string;
  mime_type: string;
  file_size_bytes: number;
  /** Set once the file is linked to an `admission_application_documents` row. */
  application_document_id?: string | null;
  document_type_id?: string | null;
};

export function isFormUploadAnswer(value: unknown): value is FormUploadAnswer {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    row.kind === "FILE_UPLOAD" &&
    typeof row.storage_bucket === "string" &&
    typeof row.storage_path === "string"
  );
}

export function isUploadedFileLike(value: unknown): value is File {
  return (
    typeof File !== "undefined" &&
    value instanceof File &&
    typeof value.size === "number"
  );
}

/** Storage path scoped by institution prefix (matches admissions bucket policies). */
export function buildFormUploadStoragePath(input: {
  institutionId: string;
  submissionId: string;
  questionKey: string;
  uniqueId: string;
  safeFileName: string;
}) {
  const key = input.questionKey.replace(/[^\w-]+/g, "_").slice(0, 60) || "file";
  return `${input.institutionId}/forms/${input.submissionId}/${key}/${input.uniqueId}-${input.safeFileName}`;
}

/** Strip non-JSON values (files) before persisting raw answers in intake payloads. */
export function stripFilesFromAnswers(answers: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(answers)) {
    if (isUploadedFileLike(value)) {
      out[key] = "[file]";
    } else if (Array.isArray(value) && value.some(isUploadedFileLike)) {
      out[key] = value.map((v) => (isUploadedFileLike(v) ? "[file]" : v));
    } else {
      out[key] = value;
    }
  }
  return out;
}
