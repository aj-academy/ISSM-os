import { z } from "zod";
import {
  isAllowedAcademicDocumentMime,
  mimeMatchesExtension,
} from "@/lib/validation/academic-documents";
import {
  ACADEMIC_COMPLIANCE_CATEGORIES,
  ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS,
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES,
  ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES,
  isAcademicComplianceReasonRequired,
  isAllowedAcademicComplianceTransition,
  type AcademicComplianceRequirementUpsertInput,
  type AcademicComplianceSubmissionStatus,
  type AcademicComplianceSubmissionUploadInput,
  type AcademicComplianceTransitionInput,
  type AcademicDocumentAllowedMime,
} from "@/types/academic-document-compliance";

export type AcademicComplianceValidationIssue = {
  field: string;
  message: string;
};

const uuidSchema = z.string().uuid();
const optionalUuid = z
  .string()
  .uuid()
  .nullable()
  .optional()
  .or(z.literal(""))
  .transform((value) => {
    if (value == null || value === "") return null;
    return value;
  });

export function safeComplianceFileName(name: string) {
  return name.replace(/[^\w.\-()+ ]+/g, "_").slice(0, 180);
}

export function buildAcademicComplianceStoragePath(input: {
  institutionId: string;
  requirementId: string;
  studentProfileId: string;
  submissionId: string;
  version: number;
  fileName: string;
}) {
  const safe = safeComplianceFileName(input.fileName);
  return [
    input.institutionId,
    "submissions",
    input.requirementId,
    input.studentProfileId,
    input.submissionId,
    `v${input.version}`,
    safe,
  ].join("/");
}

export function isAcademicComplianceStoragePath(path: string) {
  const parts = path.split("/").filter(Boolean);
  return parts.length >= 7 && parts[1] === "submissions";
}

export const academicComplianceRequirementUpsertSchema = z
  .object({
    id: optionalUuid,
    title: z.string().trim().min(1, "Title is required.").max(200),
    description: z
      .string()
      .max(2000)
      .nullable()
      .optional()
      .transform((value) => {
        if (value == null) return null;
        const trimmed = value.trim();
        return trimmed.length ? trimmed : null;
      }),
    category: z.enum(ACADEMIC_COMPLIANCE_CATEGORIES),
    requirementLevel: z.enum(ACADEMIC_COMPLIANCE_REQUIREMENT_LEVELS),
    campusId: optionalUuid,
    programmeId: optionalUuid,
    academicYearId: optionalUuid,
    batchId: optionalUuid,
    semesterId: optionalUuid,
    sectionId: optionalUuid,
    studentProfileId: optionalUuid,
    dueAt: z
      .string()
      .nullable()
      .optional()
      .or(z.literal(""))
      .transform((value, ctx) => {
        if (value == null || value === "") return null;
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Due date is invalid.",
          });
          return z.NEVER;
        }
        return date.toISOString();
      }),
    allowedMimeTypes: z
      .array(z.enum(ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES))
      .min(1)
      .max(3)
      .optional()
      .default([...ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES]),
    maxFileSizeBytes: z
      .number()
      .int()
      .positive()
      .max(ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES)
      .optional()
      .default(ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES),
    displayOrder: z.number().int().min(0).max(100000).optional().default(100),
  })
  .strict();

export const academicComplianceTransitionSchema = z
  .object({
    submissionId: uuidSchema,
    toStatus: z.enum(ACADEMIC_COMPLIANCE_SUBMISSION_STATUSES),
    reason: z.union([z.string().trim().max(2000), z.null(), z.undefined()]).optional(),
    expectedVersion: z.number().int().positive(),
  })
  .superRefine((value, ctx) => {
    if (isAcademicComplianceReasonRequired(value.toStatus)) {
      const reason = (value.reason ?? "").trim();
      if (!reason) {
        ctx.addIssue({
          code: "custom",
          path: ["reason"],
          message: "A reason is required for reject or correction.",
        });
      }
    }
    if (value.toStatus === "UPLOADED") {
      ctx.addIssue({
        code: "custom",
        path: ["toStatus"],
        message: "Cannot transition to uploaded via review.",
      });
    }
  });

export function validateAcademicComplianceRequirementUpsert(
  input: AcademicComplianceRequirementUpsertInput,
): AcademicComplianceValidationIssue[] {
  const parsed = academicComplianceRequirementUpsertSchema.safeParse(input);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => ({
    field: issue.path.join(".") || "input",
    message: issue.message,
  }));
}

export function validateAcademicComplianceUploadInput(
  input: AcademicComplianceSubmissionUploadInput,
  options?: {
    allowedMimeTypes?: readonly AcademicDocumentAllowedMime[];
    maxFileSizeBytes?: number;
  },
): AcademicComplianceValidationIssue[] {
  const issues: AcademicComplianceValidationIssue[] = [];
  const fileName = input.fileName?.trim() ?? "";
  const allowed =
    options?.allowedMimeTypes ?? (ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES as readonly AcademicDocumentAllowedMime[]);
  const maxBytes = options?.maxFileSizeBytes ?? ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES;

  if (!input.requirementId?.trim() || !uuidSchema.safeParse(input.requirementId).success) {
    issues.push({ field: "requirementId", message: "Requirement is required." });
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
  } else if (!(allowed as readonly string[]).includes(input.mimeType)) {
    issues.push({ field: "mimeType", message: "File type is not allowed for this requirement." });
  } else if (fileName && !mimeMatchesExtension(input.mimeType, fileName)) {
    issues.push({
      field: "fileName",
      message: "File extension does not match the declared MIME type.",
    });
  }

  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) {
    issues.push({ field: "byteSize", message: "File size is invalid." });
  } else if (input.byteSize > maxBytes) {
    issues.push({
      field: "byteSize",
      message: `File exceeds the ${Math.floor(maxBytes / (1024 * 1024))} MB limit.`,
    });
  }

  return issues;
}

export function validateAcademicComplianceTransition(
  input: AcademicComplianceTransitionInput,
  fromStatus?: AcademicComplianceSubmissionStatus,
): AcademicComplianceValidationIssue[] {
  const parsed = academicComplianceTransitionSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues.map((issue) => ({
      field: issue.path.join(".") || "input",
      message: issue.message,
    }));
  }
  if (fromStatus && !isAllowedAcademicComplianceTransition(fromStatus, parsed.data.toStatus)) {
    return [
      {
        field: "toStatus",
        message: `Cannot transition from ${fromStatus} to ${parsed.data.toStatus}.`,
      },
    ];
  }
  return [];
}
