import { z } from "zod";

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

const uuidField = z.string().uuid("Select a valid record.");

export const programmeInputSchema = z.object({
  code: trimmed(1, 32),
  name: trimmed(2, 120),
  description: optionalTrimmed(500),
});

const academicYearBaseSchema = z
  .object({
    code: trimmed(1, 32),
    name: trimmed(2, 120),
    startsOn: z.string().min(1, "Start date is required."),
    endsOn: z.string().min(1, "End date is required."),
  })
  .refine((data) => data.endsOn > data.startsOn, {
    message: "End date must be after start date.",
    path: ["endsOn"],
  });

/** Update academic year metadata only — programme linking uses an explicit repair action. */
export const academicYearInputSchema = academicYearBaseSchema;

/**
 * Create requires a programme so the campus cohort (batch) is always created.
 * Optional programme on create previously left years with no enrolable cohort.
 */
export const academicYearCreateInputSchema = academicYearBaseSchema.and(
  z.object({
    programmeId: uuidField,
  }),
);

/** Explicit operator confirmation to create or reactivate a missing programme–year cohort. */
export const linkProgrammeAcademicYearSchema = z.object({
  academicYearId: uuidField,
  programmeId: uuidField,
  confirm: z.literal("link-programme-cohort"),
});

export const batchInputSchema = z.object({
  programmeId: uuidField,
  academicYearId: z
    .string()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null))
    .refine((value) => value === null || z.string().uuid().safeParse(value).success, {
      message: "Select a valid academic year.",
    }),
  name: trimmed(2, 120),
  code: optionalTrimmed(32),
});

export const semesterInputSchema = z.object({
  programmeId: uuidField,
  name: trimmed(1, 80),
  sequenceNo: z.coerce.number().int().positive("Sequence must be a positive number."),
});

export const sectionInputSchema = z.object({
  batchId: uuidField,
  semesterId: uuidField,
  name: trimmed(1, 40),
  code: optionalTrimmed(32),
});

export const subjectInputSchema = z.object({
  programmeId: uuidField,
  semesterId: z
    .string()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null))
    .refine((value) => value === null || z.string().uuid().safeParse(value).success, {
      message: "Select a valid semester.",
    }),
  code: trimmed(1, 32),
  name: trimmed(2, 160),
});

export const specializationInputSchema = z.object({
  programmeId: uuidField,
  name: trimmed(2, 120),
  code: optionalTrimmed(32),
});

export const archiveInputSchema = z.object({
  id: uuidField,
  nextStatus: z.enum(["ACTIVE", "ARCHIVED"]),
});

export const deleteMasterInputSchema = z.object({
  id: uuidField,
  reason: optionalTrimmed(500),
});

export const restoreMasterInputSchema = z.object({
  id: uuidField,
});

export function zodFieldErrors(error: z.ZodError) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}
