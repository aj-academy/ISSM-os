import "server-only";

import {
  ATTENDANCE_REPORT_KINDS,
  type AttendanceReportKind,
  parseAttendanceReportFilters,
} from "@/lib/attendance/report-query";
import type { ReportTabId } from "@/components/attendance/attendance-reports-workspace";
import {
  getAttendanceOverviewMetrics,
  listAttendanceCorrectionsReport,
  listAttendanceReportFilterOptions,
  listAttendanceShortageReport,
  listDailyPresenceReport,
  listPendingAttendanceReport,
  listPeriodSessionReport,
  listSectionAttendanceReport,
  listSubjectAttendanceReport,
} from "@/server/services/attendance/reports";

export const ADMIN_REPORT_TABS: Array<{ id: ReportTabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "shortage", label: "Shortage" },
  { id: "subject", label: "Subject-wise" },
  { id: "section", label: "Section" },
  { id: "period", label: "Period-wise" },
  { id: "daily", label: "Daily Presence" },
  { id: "pending", label: "Session Status" },
  { id: "corrections", label: "Corrections" },
  { id: "ops", label: "Today" },
];

export const COORDINATOR_REPORT_TABS: Array<{ id: ReportTabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "pending", label: "Pending" },
  { id: "shortage", label: "Shortage" },
  { id: "period", label: "Period-wise" },
  { id: "daily", label: "Daily Presence" },
  { id: "corrections", label: "Correction History" },
  { id: "ops", label: "Pending review" },
];

export function parseAttendanceReportTab(
  raw: string | undefined,
  allowed: ReportTabId[],
  fallback: ReportTabId,
): ReportTabId {
  if (raw && allowed.includes(raw as ReportTabId)) return raw as ReportTabId;
  return fallback;
}

export function tabToExportKind(tab: ReportTabId): AttendanceReportKind | undefined {
  if (ATTENDANCE_REPORT_KINDS.includes(tab as AttendanceReportKind)) {
    return tab as AttendanceReportKind;
  }
  return undefined;
}

export async function loadAttendanceReportWorkspace(input: {
  searchParams: Record<string, string | string[] | undefined>;
  today: string;
  tab: ReportTabId;
  /** Soft JSON enrichment may request shortage counters after first paint. */
  includeShortage?: boolean;
}) {
  let filterError: string | undefined;
  let filter;
  try {
    filter = parseAttendanceReportFilters(input.searchParams, {
      fromDate: input.today,
      toDate: input.today,
    });
  } catch (error) {
    filterError = error instanceof Error ? error.message : "Select a valid date range.";
    filter = parseAttendanceReportFilters(
      { from: input.today, to: input.today, page: "1" },
      { fromDate: input.today, toDate: input.today },
    );
  }

  const filterOptions = await listAttendanceReportFilterOptions().catch(() => ({
    programmes: [],
    batches: [],
    semesters: [],
    sections: [],
  }));

  const empty = {
    columns: [] as string[],
    rows: [] as string[][],
    total: 0,
    page: 1,
    pageCount: 1,
    emptyMessage: "No attendance records found.",
    metrics: undefined as Array<{ label: string; value: string | number }> | undefined,
    noDataCount: undefined as number | undefined,
  };

  if (filterError) {
    return { filter, filterOptions, filterError, ...empty };
  }

  try {
    switch (input.tab) {
      case "overview": {
        // RSC first paint omits shortage embeds; soft JSON may pass includeShortage.
        const metrics = await getAttendanceOverviewMetrics(filter, {
          includeShortage: input.includeShortage === true,
        });
        return {
          filter,
          filterOptions,
          filterError,
          columns: [],
          rows: [],
          total: 0,
          page: 1,
          pageCount: 1,
          emptyMessage: "No attendance records found.",
          metrics: [
            { label: "Conducted Periods", value: metrics.conductedPeriods },
            { label: "Submitted Sessions", value: metrics.submittedSessions },
            { label: "Draft Sessions", value: metrics.draftSessions },
            { label: "No Class", value: metrics.noClass },
            { label: "Faculty Leave", value: metrics.facultyLeave },
            { label: "College Leave", value: metrics.collegeLeave },
            { label: "Cancelled", value: metrics.cancelled },
            {
              label: "Students Below 75%",
              value: metrics.studentsBelow75Incomplete ? "…" : metrics.studentsBelow75,
            },
            {
              label: "No Attendance Data",
              value: metrics.noAttendanceDataIncomplete ? "…" : metrics.noAttendanceData,
            },
          ],
          metricsIncomplete: Boolean(
            metrics.studentsBelow75Incomplete || metrics.noAttendanceDataIncomplete,
          ),
          noDataCount: undefined,
        };
      }
      case "shortage": {
        const result = await listAttendanceShortageReport(filter);
        return {
          filter,
          filterOptions,
          filterError,
          columns: [
            "Register No.",
            "Student",
            "Programme",
            "Batch",
            "Semester",
            "Section",
            "Counted",
            "Attended",
            "Present",
            "OD",
            "Absent",
            "%",
            "Status",
          ],
          rows: result.rows.map((row) => [
            row.registerNumber,
            row.studentName,
            row.programmeName,
            row.batchName,
            row.semesterName,
            row.sectionName,
            String(row.countedPeriods),
            String(row.attendedPeriods),
            String(row.presentCount),
            String(row.odCount),
            String(row.absentCount),
            row.displayPercentage,
            row.statusLabel,
          ]),
          total: result.total,
          page: result.page,
          pageCount: result.pageCount,
          emptyMessage: "No students are below the 75% requirement.",
          metrics: undefined,
          noDataCount: result.noDataCount,
        };
      }
      case "subject": {
        const result = await listSubjectAttendanceReport(filter);
        return {
          filter,
          filterOptions,
          filterError,
          columns: [
            "Register No.",
            "Student",
            "Subject",
            "Counted",
            "Present",
            "OD",
            "Absent",
            "%",
            "Status",
          ],
          rows: result.rows.map((row) => [
            row.registerNumber,
            row.studentName,
            row.subjectName,
            String(row.countedPeriods),
            String(row.presentCount),
            String(row.odCount),
            String(row.absentCount),
            row.displayPercentage ?? "—",
            row.statusLabel,
          ]),
          total: result.total,
          page: result.page,
          pageCount: result.pageCount,
          emptyMessage: "No attendance records found.",
          metrics: undefined,
          noDataCount: undefined,
        };
      }
      case "section": {
        if (!filter.sectionId) {
          return {
            filter,
            filterOptions,
            filterError: "Select a section for this report.",
            ...empty,
            emptyMessage: "Select a section for this report.",
          };
        }
        const result = await listSectionAttendanceReport(filter);
        return {
          filter,
          filterOptions,
          filterError,
          columns: ["Register No.", "Student", "Present", "OD", "Absent", "%", "Status"],
          rows: result.rows.map((row) => [
            row.registerNumber,
            row.studentName,
            String(row.presentCount),
            String(row.odCount),
            String(row.absentCount),
            row.displayPercentage ?? "—",
            row.statusLabel,
          ]),
          total: result.total,
          page: result.page,
          pageCount: result.pageCount,
          emptyMessage: "No attendance records found.",
          metrics: undefined,
          noDataCount: undefined,
        };
      }
      case "period": {
        const result = await listPeriodSessionReport(filter);
        return {
          filter,
          filterOptions,
          filterError,
          columns: [
            "Date",
            "Period",
            "Subject",
            "Section",
            "Conduct",
            "Workflow",
            "Submitted At",
          ],
          rows: result.rows.map((row) => [
            row.attendanceDate,
            row.periodLabel,
            row.subjectName,
            row.sectionName,
            row.conductLabel,
            row.workflowLabel,
            row.submittedAt ?? "—",
          ]),
          total: result.total,
          page: result.page,
          pageCount: result.pageCount,
          emptyMessage: "No attendance records found.",
          metrics: undefined,
          noDataCount: undefined,
        };
      }
      case "daily": {
        const result = await listDailyPresenceReport(filter);
        return {
          filter,
          filterOptions,
          filterError,
          columns: ["Date", "Register No.", "Student", "Morning", "Afternoon"],
          rows: result.rows.map((row) => [
            row.attendanceDate,
            row.registerNumber,
            row.studentName,
            row.morning,
            row.afternoon,
          ]),
          total: result.total,
          page: result.page,
          pageCount: result.pageCount,
          emptyMessage: "No daily presence records found for this date.",
          metrics: undefined,
          noDataCount: undefined,
        };
      }
      case "pending": {
        const result = await listPendingAttendanceReport(filter);
        return {
          filter,
          filterOptions,
          filterError,
          columns: ["Date", "Period", "Subject", "Section", "State"],
          rows: result.rows.map((row) => [
            row.attendanceDate,
            row.periodLabel,
            row.subjectName,
            row.sectionName,
            row.state,
          ]),
          total: result.total,
          page: result.page,
          pageCount: result.pageCount,
          emptyMessage: "No classes are pending attendance.",
          metrics: undefined,
          noDataCount: undefined,
        };
      }
      case "corrections": {
        const result = await listAttendanceCorrectionsReport(filter);
        return {
          filter,
          filterOptions,
          filterError,
          columns: [
            "Requested",
            "Student",
            "Register No.",
            "Date",
            "Slot",
            "Original",
            "Requested",
            "Reason",
            "By",
            "Decision",
            "Reviewed By",
          ],
          rows: result.rows.map((row) => [
            row.requestedAt.slice(0, 10),
            row.studentName,
            row.registerNumber,
            row.attendanceDate,
            row.slotLabel,
            row.originalStatus,
            row.requestedStatus,
            row.reason,
            row.requestedBy,
            row.decision,
            row.reviewedBy ?? "—",
          ]),
          total: result.total,
          page: result.page,
          pageCount: result.pageCount,
          emptyMessage: "No correction requests found.",
          metrics: undefined,
          noDataCount: undefined,
        };
      }
      default:
        return { filter, filterOptions, filterError, ...empty };
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "You do not have access to this attendance data.";
    return {
      filter,
      filterOptions,
      filterError: message.includes("access")
        ? "You do not have access to this attendance data."
        : "No attendance data is available for the selected filters.",
      ...empty,
    };
  }
}
