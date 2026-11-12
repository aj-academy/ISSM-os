import { z } from "zod";
import { isIsoWeekday } from "@/lib/timetable/day-of-week";
import { isValidTimeRange } from "@/lib/timetable/times";
import { zodFieldErrors } from "@/lib/validation/people";
import { TIMETABLE_EXCEPTION_TYPES, TIMETABLE_SCHEDULE_TYPES, TIMETABLE_STATUSES } from "@/types/timetable";

const uuidField = z.string().uuid("Select a valid record.");
const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid date.");
const clockTime = z.string().regex(/^\d{2}:\d{2}(?::\d{2})?$/, "Enter a valid time.");

const optionalText = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  });

const optionalDate = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  })
  .refine((value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value), {
    message: "Select a valid date.",
  });

export const timetableEntryInputSchema = z
  .object({
    facultyAssignmentId: uuidField,
    scheduleType: z.enum(TIMETABLE_SCHEDULE_TYPES),
    dayOfWeek: z.coerce.number().optional().nullable(),
    specificDate: optionalDate,
    effectiveFrom: optionalDate,
    effectiveTo: optionalDate,
    startTime: clockTime,
    endTime: clockTime,
    room: optionalText,
    notes: optionalText,
  })
  .superRefine((value, ctx) => {
    if (!isValidTimeRange(value.startTime, value.endTime)) {
      ctx.addIssue({
        code: "custom",
        path: ["endTime"],
        message: "End time must be after start time.",
      });
    }
    if (value.scheduleType === "WEEKLY") {
      if (value.dayOfWeek == null || !isIsoWeekday(value.dayOfWeek)) {
        ctx.addIssue({
          code: "custom",
          path: ["dayOfWeek"],
          message: "Weekly timetable requires a weekday (Monday=1 … Sunday=7).",
        });
      }
      if (!value.effectiveFrom) {
        ctx.addIssue({
          code: "custom",
          path: ["effectiveFrom"],
          message: "Weekly timetable requires an effective start date.",
        });
      }
      if (value.specificDate) {
        ctx.addIssue({
          code: "custom",
          path: ["specificDate"],
          message: "Weekly timetable must not use a specific date.",
        });
      }
    }
    if (value.scheduleType === "ONE_OFF") {
      if (!value.specificDate) {
        ctx.addIssue({
          code: "custom",
          path: ["specificDate"],
          message: "One-off timetable requires a specific date.",
        });
      }
    }
    if (value.effectiveFrom && value.effectiveTo && value.effectiveTo < value.effectiveFrom) {
      ctx.addIssue({
        code: "custom",
        path: ["effectiveTo"],
        message: "Effective end must be on or after the start date.",
      });
    }
  });

export const weeklyDraftChangeSchema = z.object({
  clientKey: z.string().trim().min(1).max(40),
  facultyAssignmentId: uuidField,
  dayOfWeek: z.number().int().min(1).max(6),
  effectiveFrom: civilDate,
  startTime: clockTime,
  endTime: clockTime,
});

export const weeklyDraftBatchSchema = z.object({
  sectionId: uuidField,
  changes: z.array(weeklyDraftChangeSchema).min(1).max(40),
});

export const timetableUpdateSchema = timetableEntryInputSchema.and(
  z.object({
    id: uuidField,
    expectedVersion: z.coerce.number().int().min(1),
  }),
);

export const timetablePublishSchema = z.object({
  id: uuidField,
  expectedVersion: z.coerce.number().int().min(1),
});

export const timetableArchiveSchema = timetablePublishSchema;

export const timetableCancelSchema = z.object({
  timetableEntryId: uuidField,
  exceptionDate: civilDate,
  reason: optionalText,
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export const timetableRescheduleSchema = z
  .object({
    timetableEntryId: uuidField,
    exceptionDate: civilDate,
    newStartTime: clockTime,
    newEndTime: clockTime,
    newRoom: optionalText,
    reason: optionalText,
    expectedVersion: z.coerce.number().int().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (!isValidTimeRange(value.newStartTime, value.newEndTime)) {
      ctx.addIssue({
        code: "custom",
        path: ["newEndTime"],
        message: "End time must be after start time.",
      });
    }
  });

export const timetableStatusFilterSchema = z.enum([...TIMETABLE_STATUSES, "ALL"]);
export const timetableScheduleFilterSchema = z.enum([...TIMETABLE_SCHEDULE_TYPES, "ALL"]);
export const timetableExceptionTypeSchema = z.enum(TIMETABLE_EXCEPTION_TYPES);

export { zodFieldErrors };
