import { z } from "zod";
import {
  ACADEMIC_MARKS_CORRECTION_DECISIONS,
  ACADEMIC_MARK_ENTRY_STATUSES,
  type AcademicMarkEntryStatus,
} from "@/types/academic-marks";

export const ACADEMIC_MARKS_REMARKS_MAX = 2000;
export const ACADEMIC_MARKS_CORRECTION_REASON_MIN = 3;
export const ACADEMIC_MARKS_CORRECTION_REASON_MAX = 2000;

const uuidField = z.string().uuid("Select a valid record.");

const optionalRemarks = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  })
  .refine(
    (value) => value === null || value.length <= ACADEMIC_MARKS_REMARKS_MAX,
    `Remarks must be at most ${ACADEMIC_MARKS_REMARKS_MAX} characters.`,
  );

const marksObtained = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === "number") return value;
    const next = value.trim();
    if (next.length === 0) return null;
    return Number(next);
  })
  .refine(
    (value) => value === null || (Number.isFinite(value) && value >= 0),
    "Marks must be zero or greater.",
  )
  .refine(
    (value) => value === null || Math.abs(Math.round(value * 100) - value * 100) < 1e-6,
    "Marks can have at most two decimal places.",
  );

export function marksObtainedCompatibleWithStatus(
  entryStatus: AcademicMarkEntryStatus,
  obtained: number | null,
) {
  if (entryStatus === "PRESENT") return obtained !== null;
  return obtained === null;
}

export function marksWithinMaximum(obtained: number | null, maximumMarks: number) {
  if (obtained === null) return true;
  return obtained >= 0 && obtained <= maximumMarks;
}

export const academicMarkDraftEntrySchema = z
  .object({
    studentProfileId: uuidField,
    entryStatus: z.enum(ACADEMIC_MARK_ENTRY_STATUSES, {
      message: "Select a valid mark status.",
    }),
    marksObtained,
    remarks: optionalRemarks,
  })
  .superRefine((data, ctx) => {
    if (!marksObtainedCompatibleWithStatus(data.entryStatus, data.marksObtained)) {
      ctx.addIssue({
        code: "custom",
        path: ["marksObtained"],
        message:
          data.entryStatus === "PRESENT"
            ? "Marks are required for Present."
            : "Marks must be empty for this status.",
      });
    }
  });

export const saveAcademicAssessmentMarksDraftSchema = z.object({
  assessmentId: uuidField,
  entries: z.array(academicMarkDraftEntrySchema).min(0),
});

export const submitAcademicAssessmentMarksSchema = z.object({
  assessmentId: uuidField,
});

export const lockAcademicAssessmentMarksSchema = z.object({
  assessmentId: uuidField,
});

export const publishAcademicAssessmentResultsSchema = z.object({
  assessmentId: uuidField,
});

export const requestAcademicAssessmentMarksCorrectionSchema = z.object({
  assessmentId: uuidField,
  reason: z
    .string()
    .transform((value) => value.trim())
    .refine(
      (value) => value.length >= ACADEMIC_MARKS_CORRECTION_REASON_MIN,
      `Reason must be at least ${ACADEMIC_MARKS_CORRECTION_REASON_MIN} characters.`,
    )
    .refine(
      (value) => value.length <= ACADEMIC_MARKS_CORRECTION_REASON_MAX,
      `Reason must be at most ${ACADEMIC_MARKS_CORRECTION_REASON_MAX} characters.`,
    ),
});

export const reviewAcademicAssessmentMarksCorrectionSchema = z.object({
  requestId: uuidField,
  decision: z.enum(ACADEMIC_MARKS_CORRECTION_DECISIONS, {
    message: "Select Approve or Reject.",
  }),
  reviewNote: optionalRemarks,
});

export type SaveAcademicAssessmentMarksDraftInput = z.infer<
  typeof saveAcademicAssessmentMarksDraftSchema
>;
export type SubmitAcademicAssessmentMarksInput = z.infer<
  typeof submitAcademicAssessmentMarksSchema
>;
export type LockAcademicAssessmentMarksInput = z.infer<typeof lockAcademicAssessmentMarksSchema>;
export type PublishAcademicAssessmentResultsInput = z.infer<
  typeof publishAcademicAssessmentResultsSchema
>;
export type RequestAcademicAssessmentMarksCorrectionInput = z.infer<
  typeof requestAcademicAssessmentMarksCorrectionSchema
>;
export type ReviewAcademicAssessmentMarksCorrectionInput = z.infer<
  typeof reviewAcademicAssessmentMarksCorrectionSchema
>;

/** Map validated draft entries to RPC jsonb payload (snake_case). */
export function toMarksDraftRpcEntries(
  entries: SaveAcademicAssessmentMarksDraftInput["entries"],
): Array<{
  student_profile_id: string;
  entry_status: AcademicMarkEntryStatus;
  marks_obtained: number | null;
  remarks: string | null;
}> {
  return entries.map((entry) => ({
    student_profile_id: entry.studentProfileId,
    entry_status: entry.entryStatus,
    marks_obtained: entry.marksObtained,
    remarks: entry.remarks,
  }));
}
