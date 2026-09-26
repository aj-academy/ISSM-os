import "server-only";

import type { AttendanceReportFilter, AttendanceReportKind } from "@/lib/attendance/report-query";
import { attendanceExportFilename } from "@/lib/attendance/report-query";
import { toCsv } from "@/lib/imports/csv";
import { AppError } from "@/lib/errors/app-error";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  listAttendanceCorrectionsReport,
  listAttendanceShortageReport,
  listDailyPresenceReport,
  listPendingAttendanceReport,
  listPeriodSessionReport,
  listSectionAttendanceReport,
  listSubjectAttendanceReport,
  requireReportViewer,
} from "@/server/services/attendance/reports";

const EXPORT_PAGE_SIZE = 5_000;

function exportFilter(filter: AttendanceReportFilter): AttendanceReportFilter {
  return { ...filter, page: 1, pageSize: EXPORT_PAGE_SIZE };
}

function stampFromFilter(filter: AttendanceReportFilter) {
  return filter.fromDate === filter.toDate ? filter.fromDate : `${filter.fromDate}_to_${filter.toDate}`;
}

export async function exportAttendanceReportCsv(input: {
  kind: AttendanceReportKind;
  filter: AttendanceReportFilter;
}) {
  const session = await requireReportViewer();
  const filter = exportFilter(input.filter);
  let headers: string[] = [];
  let rows: string[][] = [];

  switch (input.kind) {
    case "shortage": {
      const result = await listAttendanceShortageReport(filter);
      headers = [
        "Register No.",
        "Student",
        "Programme",
        "Batch",
        "Semester",
        "Section",
        "Counted Periods",
        "Attended Periods",
        "Present",
        "OD",
        "Absent",
        "Attendance %",
        "Status",
      ];
      rows = result.rows.map((row) => [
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
      ]);
      break;
    }
    case "subject": {
      const result = await listSubjectAttendanceReport(filter);
      headers = [
        "Register No.",
        "Student",
        "Subject",
        "Conducted Counted Periods",
        "Present",
        "OD",
        "Absent",
        "Attendance %",
        "Threshold Status",
      ];
      rows = result.rows.map((row) => [
        row.registerNumber,
        row.studentName,
        row.subjectName,
        String(row.countedPeriods),
        String(row.presentCount),
        String(row.odCount),
        String(row.absentCount),
        row.displayPercentage ?? "—",
        row.statusLabel,
      ]);
      break;
    }
    case "section": {
      if (!filter.sectionId) {
        throw new AppError("VALIDATION_ERROR", "Select a section for this report.");
      }
      const result = await listSectionAttendanceReport(filter);
      headers = [
        "Register No.",
        "Student",
        "Present",
        "OD",
        "Absent",
        "Academic %",
        "Threshold Status",
      ];
      rows = result.rows.map((row) => [
        row.registerNumber,
        row.studentName,
        String(row.presentCount),
        String(row.odCount),
        String(row.absentCount),
        row.displayPercentage ?? "—",
        row.statusLabel,
      ]);
      break;
    }
    case "period": {
      const result = await listPeriodSessionReport(filter);
      headers = [
        "Date",
        "Period / Time",
        "Subject",
        "Faculty",
        "Section",
        "Conduct Status",
        "Attendance Status",
        "Submitted At",
      ];
      rows = result.rows.map((row) => [
        row.attendanceDate,
        row.periodLabel,
        row.subjectName,
        row.facultyLabel,
        row.sectionName,
        row.conductLabel,
        row.workflowLabel,
        row.submittedAt ?? "",
      ]);
      break;
    }
    case "daily": {
      const result = await listDailyPresenceReport(filter);
      headers = ["Date", "Register No.", "Student", "Morning", "Afternoon"];
      rows = result.rows.map((row) => [
        row.attendanceDate,
        row.registerNumber,
        row.studentName,
        row.morning,
        row.afternoon,
      ]);
      break;
    }
    case "pending": {
      const result = await listPendingAttendanceReport(filter);
      headers = ["Date", "Period", "Subject", "Section", "State"];
      rows = result.rows.map((row) => [
        row.attendanceDate,
        row.periodLabel,
        row.subjectName,
        row.sectionName,
        row.state,
      ]);
      break;
    }
    case "corrections": {
      const result = await listAttendanceCorrectionsReport(filter);
      headers = [
        "Requested Date",
        "Student",
        "Register No.",
        "Date",
        "Subject / Slot",
        "Original Status",
        "Requested Status",
        "Reason",
        "Requested By",
        "Decision",
        "Reviewed By",
        "Reviewed At",
      ];
      rows = result.rows.map((row) => [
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
        row.reviewedBy ?? "",
        row.reviewedAt ?? "",
      ]);
      break;
    }
    default:
      throw new AppError("VALIDATION_ERROR", "Unknown attendance report.");
  }

  const filename = attendanceExportFilename(input.kind, stampFromFilter(filter));
  const csv = `\uFEFF${toCsv(headers, rows)}`;

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action: "ATTENDANCE_REPORT_EXPORTED",
    entityType: "ACADEMIC_ATTENDANCE_REPORT",
    entityId: input.kind,
    after: {
      kind: input.kind,
      fromDate: filter.fromDate,
      toDate: filter.toDate,
      rowCount: rows.length,
      filename,
    },
  });

  return { filename, csv, rowCount: rows.length };
}
