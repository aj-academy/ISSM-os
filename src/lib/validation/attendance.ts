import { z } from "zod";
import {
  ATTENDANCE_DAILY_SLOTS,
  ATTENDANCE_STATUSES,
  FACULTY_NOT_CONDUCTED_REASONS,
} from "@/types/attendance";

const civilDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD civil date.");

export const createTwiceDailySessionSchema = z
  .object({
    attendanceDate: civilDate,
    dailySlot: z.enum(ATTENDANCE_DAILY_SLOTS),
    programmeId: z.string().uuid(),
    batchId: z.string().uuid(),
    semesterId: z.string().uuid(),
    sectionId: z.string().uuid(),
    facultyAssignmentId: z.string().uuid().optional().nullable(),
    classTeacherAssignmentId: z.string().uuid().optional().nullable(),
    subjectId: z.string().uuid().optional().nullable(),
  })
  .refine((value) => !(value.facultyAssignmentId && value.classTeacherAssignmentId), {
    message: "Choose one attendance authorization.",
  });

export const createPeriodWiseSessionSchema = z.object({
  attendanceDate: civilDate,
  timetableEntryId: z.string().uuid(),
  facultyAssignmentId: z.string().uuid(),
});

export const markAttendanceEntrySchema = z.object({
  sessionId: z.string().uuid(),
  studentProfileId: z.string().uuid(),
  studentEnrolmentId: z.string().uuid(),
  status: z.enum(ATTENDANCE_STATUSES),
});

export const openTwiceDailySessionSchema = z
  .object({
    attendanceDate: civilDate,
    dailySlot: z.enum(ATTENDANCE_DAILY_SLOTS),
    facultyAssignmentId: z.string().uuid().optional(),
    classTeacherAssignmentId: z.string().uuid().optional(),
  })
  .refine((value) => Boolean(value.facultyAssignmentId) !== Boolean(value.classTeacherAssignmentId), {
    message: "Choose one attendance authorization.",
  });

export const openPeriodWiseSessionSchema = z.object({
  attendanceDate: civilDate,
  timetableEntryId: z.string().uuid(),
  facultyAssignmentId: z.string().uuid(),
});

export const saveAttendanceDraftSchema = z.object({
  sessionId: z.string().uuid(),
  marks: z
    .array(
      z.object({
        studentProfileId: z.string().uuid(),
        studentEnrolmentId: z.string().uuid(),
        status: z.enum(ATTENDANCE_STATUSES),
      }),
    )
    .min(1, "Mark at least one student before saving."),
});

export const submitAttendanceSessionSchema = z.object({
  sessionId: z.string().uuid(),
});

export const requestAttendanceCorrectionSchema = z.object({
  entryId: z.string().uuid(),
  requestedStatus: z.enum(ATTENDANCE_STATUSES),
  reason: z
    .string()
    .trim()
    .min(3, "Correction reason is required.")
    .max(2000, "Correction reason is too long."),
});

export const reviewAttendanceCorrectionSchema = z.object({
  requestId: z.string().uuid(),
  reviewComment: z.string().trim().max(2000).optional().nullable(),
});

export const markSessionNotConductedSchema = z.object({
  sessionId: z.string().uuid(),
  conductStatus: z.enum(FACULTY_NOT_CONDUCTED_REASONS),
  reason: z.string().trim().max(2000).optional().nullable(),
});

export const cancelAttendanceSessionSchema = z.object({
  sessionId: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .min(3, "Cancellation reason is required.")
    .max(2000, "Cancellation reason is too long."),
});

export const declareCollegeLeaveSchema = z.object({
  attendanceDate: civilDate,
  programmeId: z.string().uuid(),
  batchId: z.string().uuid(),
  semesterId: z.string().uuid(),
  sectionId: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .min(3, "College Leave reason is required.")
    .max(2000, "College Leave reason is too long."),
});

export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!out[key]) {
      out[key] = issue.message;
    }
  }
  return out;
}
