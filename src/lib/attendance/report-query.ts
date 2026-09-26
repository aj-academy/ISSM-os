import { z } from "zod";

const civilDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD civil date.");

/** Technical safety ceiling for attendance report date ranges. */
export const ATTENDANCE_REPORT_MAX_RANGE_DAYS = 120;

export const ATTENDANCE_REPORT_KINDS = [
  "shortage",
  "subject",
  "section",
  "period",
  "daily",
  "pending",
  "corrections",
] as const;
export type AttendanceReportKind = (typeof ATTENDANCE_REPORT_KINDS)[number];

export const attendanceReportFilterSchema = z
  .object({
    fromDate: civilDate,
    toDate: civilDate,
    programmeId: z.string().uuid().optional(),
    batchId: z.string().uuid().optional(),
    semesterId: z.string().uuid().optional(),
    sectionId: z.string().uuid().optional(),
    subjectId: z.string().uuid().optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(10).max(100).default(25),
  })
  .superRefine((value, ctx) => {
    if (value.fromDate > value.toDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Select a valid date range.",
        path: ["toDate"],
      });
    }
    const from = Date.parse(`${value.fromDate}T00:00:00Z`);
    const to = Date.parse(`${value.toDate}T00:00:00Z`);
    const days = Math.floor((to - from) / 86_400_000) + 1;
    if (days > ATTENDANCE_REPORT_MAX_RANGE_DAYS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Date range cannot exceed ${ATTENDANCE_REPORT_MAX_RANGE_DAYS} days.`,
        path: ["toDate"],
      });
    }
  });

export type AttendanceReportFilter = z.infer<typeof attendanceReportFilterSchema>;

export function parseAttendanceReportFilters(
  raw: Record<string, string | string[] | undefined>,
  defaults: { fromDate: string; toDate: string },
): AttendanceReportFilter {
  const pick = (key: string) => {
    const value = raw[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const parsed = attendanceReportFilterSchema.safeParse({
    fromDate: pick("from") || defaults.fromDate,
    toDate: pick("to") || defaults.toDate,
    programmeId: pick("programmeId") || undefined,
    batchId: pick("batchId") || undefined,
    semesterId: pick("semesterId") || undefined,
    sectionId: pick("sectionId") || undefined,
    subjectId: pick("subjectId") || undefined,
    search: pick("q") || undefined,
    page: pick("page") || 1,
    pageSize: pick("pageSize") || 25,
  });
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid report filters.";
    throw new Error(message);
  }
  return parsed.data;
}

export function attendanceExportFilename(kind: AttendanceReportKind, stamp: string) {
  const map: Record<AttendanceReportKind, string> = {
    shortage: "attendance-shortage",
    subject: "subject-attendance",
    section: "section-attendance",
    period: "period-sessions",
    daily: "daily-presence",
    pending: "pending-attendance",
    corrections: "attendance-corrections",
  };
  return `${map[kind]}-${stamp}.csv`;
}
