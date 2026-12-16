import {
  ACADEMIC_TEACHING_MATERIAL_CATEGORIES,
  ACADEMIC_TEACHING_MATERIALS_ALLOWED_MIME_TYPES,
  ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_BYTES,
  ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_MB,
  ACADEMIC_TEACHING_MATERIALS_MIME_EXTENSIONS,
  type AcademicTeachingMaterialAllowedMime,
  type AcademicTeachingMaterialCategory,
  type AcademicTeachingMaterialDraftUpdateInput,
  type AcademicTeachingMaterialUploadInput,
} from "@/types/academic-teaching-materials";

export type AcademicTeachingMaterialValidationIssue = {
  field: string;
  message: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function extensionOf(fileName: string) {
  const idx = fileName.lastIndexOf(".");
  if (idx < 0) return "";
  return fileName.slice(idx).toLowerCase();
}

export function isAllowedAcademicTeachingMaterialMime(
  mimeType: string,
): mimeType is AcademicTeachingMaterialAllowedMime {
  return (ACADEMIC_TEACHING_MATERIALS_ALLOWED_MIME_TYPES as readonly string[]).includes(mimeType);
}

export function teachingMaterialMimeMatchesExtension(
  mimeType: AcademicTeachingMaterialAllowedMime,
  fileName: string,
) {
  const ext = extensionOf(fileName);
  return (ACADEMIC_TEACHING_MATERIALS_MIME_EXTENSIONS[mimeType] as readonly string[]).includes(ext);
}

function isUuid(value: string) {
  return UUID_RE.test(value);
}

function validateTitleDescriptionCategory(input: {
  title?: string;
  description?: string | null;
  category?: string;
}): AcademicTeachingMaterialValidationIssue[] {
  const issues: AcademicTeachingMaterialValidationIssue[] = [];
  const title = input.title?.trim() ?? "";
  if (!title) {
    issues.push({ field: "title", message: "Title is required." });
  } else if (title.length > 200) {
    issues.push({ field: "title", message: "Title must be at most 200 characters." });
  }

  if (input.description != null && input.description.length > 5000) {
    issues.push({ field: "description", message: "Description must be at most 5000 characters." });
  }

  if (
    !(ACADEMIC_TEACHING_MATERIAL_CATEGORIES as readonly string[]).includes(
      String(input.category ?? ""),
    )
  ) {
    issues.push({ field: "category", message: "Material category is invalid." });
  }

  return issues;
}

function validateAssignmentIds(assignmentIds: string[] | undefined | null, required: boolean) {
  const issues: AcademicTeachingMaterialValidationIssue[] = [];
  if (!assignmentIds || assignmentIds.length === 0) {
    if (required) {
      issues.push({ field: "assignmentIds", message: "Select at least one class section." });
    }
    return issues;
  }
  for (const id of assignmentIds) {
    if (!isUuid(id)) {
      issues.push({ field: "assignmentIds", message: "One or more assignment IDs are invalid." });
      break;
    }
  }
  return issues;
}

export function validateAcademicTeachingMaterialUploadInput(
  input: AcademicTeachingMaterialUploadInput,
): AcademicTeachingMaterialValidationIssue[] {
  const issues = validateTitleDescriptionCategory(input);
  const fileName = input.fileName?.trim() ?? "";

  for (const field of ["subjectId", "programmeId", "batchId", "semesterId"] as const) {
    if (!input[field]?.trim() || !isUuid(input[field])) {
      issues.push({ field, message: "Class scope is incomplete or invalid." });
    }
  }

  issues.push(...validateAssignmentIds(input.assignmentIds, true));

  if (!fileName) {
    issues.push({ field: "fileName", message: "File name is required." });
  } else if (fileName.length > 255) {
    issues.push({ field: "fileName", message: "File name is too long." });
  } else if (/[\\/]/.test(fileName)) {
    issues.push({ field: "fileName", message: "File name must not include path separators." });
  }

  if (!isAllowedAcademicTeachingMaterialMime(input.mimeType)) {
    issues.push({
      field: "mimeType",
      message: "File type is not allowed. Use PDF, Word, PowerPoint, text, JPEG, or PNG.",
    });
  } else if (fileName && !teachingMaterialMimeMatchesExtension(input.mimeType, fileName)) {
    issues.push({ field: "fileName", message: "File extension does not match the declared MIME type." });
  }

  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) {
    issues.push({ field: "byteSize", message: "File size is invalid." });
  } else if (input.byteSize > ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_BYTES) {
    issues.push({
      field: "byteSize",
      message: `File exceeds the ${ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_MB} MB limit.`,
    });
  }

  return issues;
}

export function validateAcademicTeachingMaterialDraftUpdate(
  input: AcademicTeachingMaterialDraftUpdateInput,
): AcademicTeachingMaterialValidationIssue[] {
  const issues = validateTitleDescriptionCategory(input);
  if (!input.materialId?.trim() || !isUuid(input.materialId)) {
    issues.push({ field: "materialId", message: "Material id is invalid." });
  }
  if (input.assignmentIds !== undefined && input.assignmentIds !== null) {
    issues.push(...validateAssignmentIds(input.assignmentIds, true));
  }
  return issues;
}

export function parseTeachingMaterialCategory(
  raw: string,
): AcademicTeachingMaterialCategory | null {
  if ((ACADEMIC_TEACHING_MATERIAL_CATEGORIES as readonly string[]).includes(raw)) {
    return raw as AcademicTeachingMaterialCategory;
  }
  return null;
}
