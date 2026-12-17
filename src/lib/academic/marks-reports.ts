import { toCsv } from "@/lib/imports/csv";
import { markEntryStatusLabel } from "@/lib/academic/marks-ui";
import type { AcademicMarkEntryStatus } from "@/types/academic-marks";

export const STUDENT_RESULTS_PATH = "/academics/student/results";

export const ADMIN_MARKS_REPORTS_PATH = "/academics/admin/marks/reports";
export const COORDINATOR_MARKS_REPORTS_PATH = "/academics/coordinator/marks/reports";
export const FACULTY_MARKS_REPORTS_PATH = "/academics/faculty/marks/reports";

export const MARKS_REPORT_KINDS = ["mark_sheet", "student_wise", "class_summary"] as const;
export type MarksReportKind = (typeof MARKS_REPORT_KINDS)[number];

export const MARKS_REPORT_KIND_LABELS: Record<MarksReportKind, string> = {
  mark_sheet: "Assessment Mark Sheet",
  student_wise: "Student-wise Marks",
  class_summary: "Class Summary",
};

export const MARKS_REPORT_CSV_HEADERS = [
  "Assessment",
  "Type",
  "Subject",
  "Section",
  "Student Name",
  "Register Number",
  "Entry Status",
  "Marks Obtained",
  "Maximum Marks",
  "Remarks",
  "Published",
] as const;

export type MarksReportSheetRow = {
  assessmentId: string;
  assessmentTitle: string;
  assessmentType: string;
  programmeLabel?: string;
  programmeCode?: string;
  subjectLabel: string;
  sectionLabel: string;
  studentProfileId: string;
  studentName: string;
  registerNumber: string;
  entryStatus: AcademicMarkEntryStatus;
  marksObtained: number | null;
  maximumMarks: number;
  remarks: string | null;
  resultsPublishedAt: string | null;
};

export type MarksClassSummary = {
  totalRoster: number;
  presentNumeric: number;
  absent: number;
  withheld: number;
  notEvaluated: number;
  average: number | null;
  highest: number | null;
  lowest: number | null;
};

export function marksReportsPath(role: "ACADEMIC_ADMIN" | "FACULTY_COORDINATOR" | "FACULTY") {
  if (role === "FACULTY") return FACULTY_MARKS_REPORTS_PATH;
  if (role === "FACULTY_COORDINATOR") return COORDINATOR_MARKS_REPORTS_PATH;
  return ADMIN_MARKS_REPORTS_PATH;
}

export function formatStudentResultDisplay(
  entryStatus: AcademicMarkEntryStatus,
  marksObtained: number | null,
  maximumMarks: number,
) {
  if (entryStatus === "PRESENT") {
    const marks = marksObtained == null ? "—" : String(marksObtained);
    return `${marks} / ${maximumMarks}`;
  }
  return markEntryStatusLabel(entryStatus);
}

/** Numeric summaries exclude ABSENT / WITHHELD / NOT_EVALUATED (not treated as zero). */
export function summarizeMarksClass(rows: ReadonlyArray<{ entryStatus: AcademicMarkEntryStatus; marksObtained: number | null }>): MarksClassSummary {
  let presentNumeric = 0;
  let absent = 0;
  let withheld = 0;
  let notEvaluated = 0;
  const numeric: number[] = [];

  for (const row of rows) {
    if (row.entryStatus === "PRESENT" && row.marksObtained != null && Number.isFinite(row.marksObtained)) {
      presentNumeric += 1;
      numeric.push(row.marksObtained);
    } else if (row.entryStatus === "ABSENT") {
      absent += 1;
    } else if (row.entryStatus === "WITHHELD") {
      withheld += 1;
    } else {
      notEvaluated += 1;
    }
  }

  if (numeric.length === 0) {
    return {
      totalRoster: rows.length,
      presentNumeric,
      absent,
      withheld,
      notEvaluated,
      average: null,
      highest: null,
      lowest: null,
    };
  }

  const sum = numeric.reduce((acc, value) => acc + value, 0);
  return {
    totalRoster: rows.length,
    presentNumeric,
    absent,
    withheld,
    notEvaluated,
    average: Math.round((sum / numeric.length) * 100) / 100,
    highest: Math.max(...numeric),
    lowest: Math.min(...numeric),
  };
}

export function marksReportRowsToCsv(rows: MarksReportSheetRow[]) {
  const body = rows.map((row) => [
    row.assessmentTitle,
    row.assessmentType,
    row.subjectLabel,
    row.sectionLabel,
    row.studentName,
    row.registerNumber,
    markEntryStatusLabel(row.entryStatus),
    row.marksObtained == null ? "" : String(row.marksObtained),
    String(row.maximumMarks),
    row.remarks ?? "",
    row.resultsPublishedAt ? "Published" : "Not published",
  ]);
  return `\uFEFF${toCsv([...MARKS_REPORT_CSV_HEADERS], body)}`;
}

/** Student Results / Marks report copy must stay free of pass/fail and GPA vocabulary. */
export function marksPhase3CopyIsAllowed(text: string) {
  const lower = text.toLowerCase();
  if (/\bpass\b|\bfail\b|\bpercentage\b|\bgpa\b|\bcgpa\b|\bweightage\b|\bgrade\b/.test(lower)) {
    return false;
  }
  return true;
}

export function studentCanSeePublishedResult(resultsPublishedAt: string | null | undefined) {
  return resultsPublishedAt != null && String(resultsPublishedAt).trim().length > 0;
}
