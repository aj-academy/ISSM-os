import { z } from "zod";
import { ASSIGNMENT_STATUSES, ENROLMENT_STATUSES } from "@/types/academic-mapping";
import { zodFieldErrors } from "@/lib/validation/people";

const uuidField = z.string().uuid("Select a valid record.");
const optionalUuid = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  })
  .refine((value) => value === null || z.string().uuid().safeParse(value).success, {
    message: "Select a valid record.",
  });

export const enrolmentInputSchema = z.object({
  studentProfileId: uuidField,
  programmeId: uuidField,
  batchId: uuidField,
  semesterId: uuidField,
  sectionId: uuidField,
  specializationId: optionalUuid,
  effectiveFrom: z.string().min(1, "Effective date is required."),
  changeReason: z
    .string()
    .optional()
    .nullable()
    .transform((value) => {
      const next = value?.trim() ?? "";
      return next.length === 0 ? null : next;
    }),
});

export const progressInputSchema = enrolmentInputSchema;

const optionalDateString = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  });

const optionalReasonString = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  });

export const assignmentInputSchema = z
  .object({
    facultyProfileId: uuidField,
    subjectId: uuidField,
    programmeId: uuidField,
    batchId: uuidField,
    semesterId: uuidField,
    sectionId: uuidField,
    specializationId: optionalUuid,
    effectiveFrom: z.string().min(1, "Effective start date is required."),
    effectiveTo: optionalDateString,
    changeReason: optionalReasonString,
  })
  .superRefine((value, ctx) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom) {
      ctx.addIssue({
        code: "custom",
        path: ["effectiveTo"],
        message: "Effective end date cannot be before effective start date.",
      });
    }
  });

export const updateAssignmentSchema = z
  .object({
    id: uuidField,
    effectiveFrom: z.string().min(1, "Effective start date is required."),
    effectiveTo: optionalDateString,
    changeReason: optionalReasonString,
  })
  .superRefine((value, ctx) => {
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom) {
      ctx.addIssue({
        code: "custom",
        path: ["effectiveTo"],
        message: "Effective end date cannot be before effective start date.",
      });
    }
  });

export const endAssignmentSchema = z.object({
  id: uuidField,
  effectiveTo: z.string().min(1, "End date is required."),
  changeReason: optionalReasonString,
});

export const reactivateAssignmentSchema = z.object({
  id: uuidField,
  effectiveFrom: z
    .string()
    .optional()
    .nullable()
    .transform((value) => {
      const next = value?.trim() ?? "";
      return next.length === 0 ? undefined : next;
    }),
  changeReason: optionalReasonString,
});

export const closeResponsibilitySchema = z.object({
  assignmentId: uuidField,
  campusId: optionalUuid,
  effectiveTo: optionalDateString,
  reason: optionalReasonString,
});

export const coordinatorScopeInputSchema = z
  .object({
    userRoleId: uuidField,
    programmeId: uuidField,
    batchId: optionalUuid,
    semesterId: optionalUuid,
    sectionId: optionalUuid,
  })
  .superRefine((value, ctx) => {
    if (value.sectionId && (!value.batchId || !value.semesterId)) {
      ctx.addIssue({
        code: "custom",
        path: ["sectionId"],
        message: "Section scope requires a batch and semester.",
      });
    }
    if (value.batchId && !value.programmeId) {
      ctx.addIssue({
        code: "custom",
        path: ["batchId"],
        message: "Batch scope requires a programme.",
      });
    }
    if (value.semesterId && !value.programmeId) {
      ctx.addIssue({
        code: "custom",
        path: ["semesterId"],
        message: "Semester scope requires a programme.",
      });
    }
  });

export const applyPendingMappingSchema = z.object({
  importJobRowId: uuidField,
});

export const mappingListStatusSchema = z.enum(["ACTIVE", "ENDED", "CLOSED", "ALL", ...ASSIGNMENT_STATUSES, ...ENROLMENT_STATUSES]);

export { zodFieldErrors };
