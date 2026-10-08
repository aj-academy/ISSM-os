import { z } from "zod";

const topicSchema = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => value.length >= 1, "Topic is required.")
  .refine((value) => value.length <= 400, "Topic is too long.");

export const syllabusUnitSchema = z.object({
  unitNumber: z.coerce.number().int().positive(),
  title: z
    .string()
    .transform((value) => value.trim())
    .refine((value) => value.length >= 1, "Unit title is required.")
    .refine((value) => value.length <= 200, "Unit title is too long."),
  topics: z.array(topicSchema).max(40),
  teachingHours: z.number().int().nonnegative().nullable().optional(),
});

export const subjectSyllabusInputSchema = z.object({
  subjectId: z.string().uuid("Select a valid subject."),
  overview: z
    .string()
    .optional()
    .nullable()
    .transform((value) => {
      const next = value?.trim() ?? "";
      return next.length === 0 ? null : next;
    })
    .refine((value) => value === null || value.length <= 8000, "Overview is too long."),
  units: z.array(syllabusUnitSchema).max(40),
});

export type SyllabusUnit = z.infer<typeof syllabusUnitSchema>;
export type SubjectSyllabusInput = z.infer<typeof subjectSyllabusInputSchema>;
