import {
  ACADEMIC_DOCUMENT_CATEGORIES,
  ACADEMIC_DOCUMENT_OWNER_TYPES,
  ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES,
  ACADEMIC_DOCUMENTS_MIME_EXTENSIONS,
  type AcademicDocumentAllowedMime,
  type AcademicDocumentCategory,
  type AcademicDocumentOwnerType,
  type AcademicDocumentUploadInput,
} from "@/types/academic-documents";

export type AcademicDocumentValidationIssue = {
  field: string;
  message: string;
};

function extensionOf(fileName: string) {
  const idx = fileName.lastIndexOf(".");
  if (idx < 0) return "";
  return fileName.slice(idx).toLowerCase();
}

export function isAllowedAcademicDocumentMime(mimeType: string): mimeType is AcademicDocumentAllowedMime {
  return (ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType);
}

export function mimeMatchesExtension(mimeType: AcademicDocumentAllowedMime, fileName: string) {
  const ext = extensionOf(fileName);
  return (ACADEMIC_DOCUMENTS_MIME_EXTENSIONS[mimeType] as readonly string[]).includes(ext);
}

export function validateAcademicDocumentUploadInput(
  input: AcademicDocumentUploadInput,
): AcademicDocumentValidationIssue[] {
  const issues: AcademicDocumentValidationIssue[] = [];
  const title = input.title?.trim() ?? "";
  const fileName = input.fileName?.trim() ?? "";

  if (!title) {
    issues.push({ field: "title", message: "Title is required." });
  } else if (title.length > 200) {
    issues.push({ field: "title", message: "Title must be at most 200 characters." });
  }

  if (!(ACADEMIC_DOCUMENT_OWNER_TYPES as readonly string[]).includes(input.ownerType)) {
    issues.push({ field: "ownerType", message: "Owner type is invalid." });
  }

  if (!(ACADEMIC_DOCUMENT_CATEGORIES as readonly string[]).includes(input.category)) {
    issues.push({ field: "category", message: "Document category is invalid." });
  }

  if (!input.ownerProfileId?.trim()) {
    issues.push({ field: "ownerProfileId", message: "Owner is required." });
  }

  if (!fileName) {
    issues.push({ field: "fileName", message: "File name is required." });
  } else if (fileName.length > 255) {
    issues.push({ field: "fileName", message: "File name is too long." });
  } else if (/[\\/]/.test(fileName)) {
    issues.push({ field: "fileName", message: "File name must not include path separators." });
  }

  if (!isAllowedAcademicDocumentMime(input.mimeType)) {
    issues.push({ field: "mimeType", message: "File type is not allowed." });
  } else if (fileName && !mimeMatchesExtension(input.mimeType, fileName)) {
    issues.push({ field: "fileName", message: "File extension does not match the declared MIME type." });
  }

  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) {
    issues.push({ field: "byteSize", message: "File size is invalid." });
  } else if (input.byteSize > ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES) {
    issues.push({
      field: "byteSize",
      message: `File exceeds the ${Math.floor(ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB limit.`,
    });
  }

  if (input.description != null && input.description.length > 2000) {
    issues.push({ field: "description", message: "Description must be at most 2000 characters." });
  }

  // Owner/category coherence (student categories for student owners, etc.)
  if (
    (ACADEMIC_DOCUMENT_OWNER_TYPES as readonly string[]).includes(input.ownerType) &&
    (ACADEMIC_DOCUMENT_CATEGORIES as readonly string[]).includes(input.category)
  ) {
    const owner = input.ownerType as AcademicDocumentOwnerType;
    const category = input.category as AcademicDocumentCategory;
    const studentCategory = category.startsWith("STUDENT_");
    const facultyCategory = category.startsWith("FACULTY_");
    if (owner === "STUDENT" && !studentCategory) {
      issues.push({ field: "category", message: "Category does not match student ownership." });
    }
    if (owner === "FACULTY" && !facultyCategory) {
      issues.push({ field: "category", message: "Category does not match faculty ownership." });
    }
  }

  return issues;
}
