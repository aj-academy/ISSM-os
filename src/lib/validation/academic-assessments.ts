import { z } from "zod";
import {
  isAssessmentCivilDateTime,
  isAssessmentEndBeforeStart,
} from "@/lib/academic/assessment-schedule";
import { zodFieldErrors } from "@/lib/validation/people";
import { ACADEMIC_ASSESSMENT_TYPES } from "@/types/academic-assessments";

export const ACADEMIC_ASSESSMENT_MAX_MARKS_LIMIT = 1000;

const uuidField = z.string().uuid("Select a valid record.");

const trimmed = (min: number, max: number) =>
  z
    .string()
    .transform((value) => value.trim())
    .refine((value) => value.length >= min, `Must be at least ${min} characters.`)
    .refine((value) => value.length <= max, `Must be at most ${max} characters.`);

const optionalTrimmed = (max: number) =>
  z
    .string()
    .optional()
    .nullable()
    .transform((value) => {
      const next = value?.trim() ?? "";
      return next.length === 0 ? null : next;
    })
    .refine((value) => value === null || value.length <= max, `Must be at most ${max} characters.`);

const requiredCivilDateTime = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => isAssessmentCivilDateTime(value), "Enter a valid date and time.");

const optionalCivilDateTime = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  })
  .refine((value) => value === null || isAssessmentCivilDateTime(value), "Enter a valid date and time.");

const maximumMarks = z
  .union([z.string(), z.number()])
  .transform((value) => (typeof value === "number" ? value : Number(value.trim() || Number.NaN)))
  .refine((value) => Number.isFinite(value) && value > 0, "Maximum marks must be greater than zero.")
  .refine(
    (value) => value <= ACADEMIC_ASSESSMENT_MAX_MARKS_LIMIT,
    `Maximum marks cannot exceed ${ACADEMIC_ASSESSMENT_MAX_MARKS_LIMIT}.`,
  )
  .refine(
    (value) => Math.abs(Math.round(value * 100) - value * 100) < 1e-6,
    "Maximum marks can have at most two decimal places.",
  );

export const academicAssessmentScopeSchema = z.object({
  programmeId: uuidField,
  batchId: uuidField,
  semesterId: uuidField,
  sectionId: uuidField,
  subjectId: uuidField,
});

const detailFields = {
  title: trimmed(2, 160),
  assessmentType: z.enum(ACADEMIC_ASSESSMENT_TYPES, { message: "Select a valid assessment type." }),
  startsAt: requiredCivilDateTime,
  endsAt: optionalCivilDateTime,
  maximumMarks,
  instructions: optionalTrimmed(4000),
};

function refineSchedule(data: { startsAt: string; endsAt: string | null }, ctx: z.RefinementCtx) {
  if (
    isAssessmentCivilDateTime(data.startsAt) &&
    data.endsAt !== null &&
    isAssessmentCivilDateTime(data.endsAt) &&
    isAssessmentEndBeforeStart(data.startsAt, data.endsAt)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["endsAt"],
      message: "End time cannot be before the start time.",
    });
  }
}

export const createAcademicAssessmentSchema = academicAssessmentScopeSchema
  .extend(detailFields)
  .superRefine(refineSchedule);

/** Scope is fixed at creation; only details change while DRAFT. */
export const updateDraftAcademicAssessmentSchema = z
  .object({ id: uuidField, ...detailFields })
  .superRefine(refineSchedule);

export const scheduleAcademicAssessmentSchema = z.object({ id: uuidField });

export const rescheduleAcademicAssessmentSchema = z
  .object({
    id: uuidField,
    startsAt: requiredCivilDateTime,
    endsAt: optionalCivilDateTime,
    instructions: optionalTrimmed(4000),
  })
  .superRefine(refineSchedule);

export const completeAcademicAssessmentSchema = z.object({ id: uuidField });

export const cancelAcademicAssessmentSchema = z.object({
  id: uuidField,
  cancellationReason: trimmed(3, 1000),
});

export type CreateAcademicAssessmentInput = z.infer<typeof createAcademicAssessmentSchema>;
export type UpdateDraftAcademicAssessmentInput = z.infer<typeof updateDraftAcademicAssessmentSchema>;
export type RescheduleAcademicAssessmentInput = z.infer<typeof rescheduleAcademicAssessmentSchema>;
export type CancelAcademicAssessmentInput = z.infer<typeof cancelAcademicAssessmentSchema>;

export { zodFieldErrors };
