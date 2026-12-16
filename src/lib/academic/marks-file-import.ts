/**
 * Physical examination marks file import (CSV / spreadsheet text).
 * Bound to an assessment roster — never invents students.
 */

import { marksWithinMaximum } from "@/lib/validation/academic-marks";
import {
  ACADEMIC_MARK_ENTRY_STATUSES,
  type AcademicMarkEntryStatus,
} from "@/types/academic-marks";

export const MARKS_IMPORT_HEADERS = [
  "student_profile_id",
  "register_number",
  "student_name",
  "maximum_marks",
  "marks_obtained",
  "attendance_status",
  "remarks",
] as const;

export const MARKS_REGISTER_TEMPLATE_HEADERS = [
  "student_profile_id",
  "register_number",
  "student_name",
  "programme",
  "batch",
  "semester",
  "section",
  "subject",
  "marks_category",
  "maximum_marks",
  "marks_obtained",
  "attendance_status",
  "remarks",
] as const;

export type MarksImportAcademicContext = {
  programmeLabel: string;
  batchLabel: string;
  semesterLabel: string;
  sectionLabel: string;
  subjectLabel: string;
  marksCategory: string;
};

export type MarksImportRosterStudent = {
  studentProfileId: string;
  registerNumber: string;
  studentName: string;
};

export type MarksImportParsedRow = {
  rowNumber: number;
  studentProfileId: string;
  registerNumber: string;
  studentName: string;
  entryStatus: AcademicMarkEntryStatus;
  marksObtained: number | null;
  remarks: string | null;
};

export type MarksImportIssue = {
  rowNumber: number;
  code: string;
  message: string;
};

export type MarksImportPreview = {
  ok: boolean;
  rows: MarksImportParsedRow[];
  issues: MarksImportIssue[];
  duplicateKeys: string[];
  matchedCount: number;
  unmatchedCount: number;
};

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, "_");
}

function parseStatus(raw: string): AcademicMarkEntryStatus | null {
  const v = raw.trim().toUpperCase().replace(/\s+/g, "_");
  if (!v) return "NOT_EVALUATED";
  if (v === "PRESENT" || v === "ATTENDED") return "PRESENT";
  if (v === "ABSENT") return "ABSENT";
  if (v === "WITHHELD" || v === "EXEMPTED" || v === "EXEMPT") return "WITHHELD";
  if (v === "NOT_EVALUATED" || v === "BLANK" || v === "UNENTERED") return "NOT_EVALUATED";
  if ((ACADEMIC_MARK_ENTRY_STATUSES as readonly string[]).includes(v)) {
    return v as AcademicMarkEntryStatus;
  }
  return null;
}

export function buildMarksImportTemplateCsv(input: {
  maximumMarks: number;
  students: MarksImportRosterStudent[];
  academicContext?: MarksImportAcademicContext;
}): string {
  if (input.academicContext) {
    const ctx = input.academicContext;
    const header = MARKS_REGISTER_TEMPLATE_HEADERS.join(",");
    const lines = input.students.map((s) =>
      [
        s.studentProfileId,
        csvEscape(s.registerNumber),
        csvEscape(s.studentName),
        csvEscape(ctx.programmeLabel),
        csvEscape(ctx.batchLabel),
        csvEscape(ctx.semesterLabel),
        csvEscape(ctx.sectionLabel),
        csvEscape(ctx.subjectLabel),
        csvEscape(ctx.marksCategory),
        String(input.maximumMarks),
        "",
        "NOT_EVALUATED",
        "",
      ].join(","),
    );
    return [header, ...lines].join("\n");
  }
  const header = MARKS_IMPORT_HEADERS.join(",");
  const lines = input.students.map((s) =>
    [
      s.studentProfileId,
      csvEscape(s.registerNumber),
      csvEscape(s.studentName),
      String(input.maximumMarks),
      "",
      "NOT_EVALUATED",
      "",
    ].join(","),
  );
  return [header, ...lines].join("\n");
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function parseMarksImportCsv(input: {
  text: string;
  maximumMarks: number;
  students: MarksImportRosterStudent[];
  academicContext?: MarksImportAcademicContext;
}): MarksImportPreview {
  const byId = new Map(input.students.map((s) => [s.studentProfileId, s]));
  const byReg = new Map(
    input.students.map((s) => [s.registerNumber.trim().toUpperCase(), s]),
  );
  const lines = input.text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  const issues: MarksImportIssue[] = [];
  if (lines.length === 0) {
    return {
      ok: false,
      rows: [],
      issues: [{ rowNumber: 0, code: "EMPTY", message: "File is empty." }],
      duplicateKeys: [],
      matchedCount: 0,
      unmatchedCount: 0,
    };
  }

  const headers = splitCsvLine(lines[0]!).map(normalizeHeader);
  const idx = (name: string) => headers.indexOf(name);
  const idIdx = idx("student_profile_id");
  const regIdx = idx("register_number");
  const nameIdx = idx("student_name");
  const marksIdx = idx("marks_obtained");
  const statusIdx = idx("attendance_status") >= 0 ? idx("attendance_status") : idx("entry_status");
  const remarksIdx = idx("remarks");
  const maxIdx = idx("maximum_marks");
  const programmeIdx = idx("programme");
  const batchIdx = idx("batch");
  const semesterIdx = idx("semester");
  const sectionIdx = idx("section");
  const subjectIdx = idx("subject");
  const categoryIdx = idx("marks_category");

  if (idIdx < 0 && regIdx < 0) {
    issues.push({
      rowNumber: 1,
      code: "HEADER",
      message: "Template must include student_profile_id or register_number.",
    });
    return { ok: false, rows: [], issues, duplicateKeys: [], matchedCount: 0, unmatchedCount: 0 };
  }

  const seen = new Set<string>();
  const duplicateKeys: string[] = [];
  const rows: MarksImportParsedRow[] = [];
  let unmatchedCount = 0;

  for (let i = 1; i < lines.length; i += 1) {
    const rowNumber = i + 1;
    const cols = splitCsvLine(lines[i]!);
    const rawId = idIdx >= 0 ? (cols[idIdx] ?? "").trim() : "";
    const rawReg = regIdx >= 0 ? (cols[regIdx] ?? "").trim() : "";
    const rawName = nameIdx >= 0 ? (cols[nameIdx] ?? "").trim() : "";
    const rawMarks = marksIdx >= 0 ? (cols[marksIdx] ?? "").trim() : "";
    const rawStatus = statusIdx >= 0 ? (cols[statusIdx] ?? "").trim() : "";
    const rawRemarks = remarksIdx >= 0 ? (cols[remarksIdx] ?? "").trim() : "";
    const rawMax = maxIdx >= 0 ? (cols[maxIdx] ?? "").trim() : "";

    if (rawMax && Number(rawMax) !== Number(input.maximumMarks)) {
      issues.push({
        rowNumber,
        code: "MAX_MISMATCH",
        message: `maximum_marks must be ${input.maximumMarks} for this examination.`,
      });
    }

    if (input.academicContext) {
      const ctx = input.academicContext;
      const norm = (v: string) => v.trim().toLowerCase();
      const rawSubject = subjectIdx >= 0 ? (cols[subjectIdx] ?? "").trim() : "";
      if (rawSubject && norm(rawSubject) !== norm(ctx.subjectLabel)) {
        issues.push({
          rowNumber,
          code: "SUBJECT_MISMATCH",
          message: `Subject "${rawSubject}" does not match selected subject "${ctx.subjectLabel}".`,
        });
        continue;
      }
      const rawSection = sectionIdx >= 0 ? (cols[sectionIdx] ?? "").trim() : "";
      if (rawSection && norm(rawSection) !== norm(ctx.sectionLabel)) {
        issues.push({
          rowNumber,
          code: "MAPPING_MISMATCH",
          message: `Section "${rawSection}" does not match selected section "${ctx.sectionLabel}".`,
        });
        continue;
      }
      const rawProgramme = programmeIdx >= 0 ? (cols[programmeIdx] ?? "").trim() : "";
      if (rawProgramme && norm(rawProgramme) !== norm(ctx.programmeLabel)) {
        issues.push({
          rowNumber,
          code: "MAPPING_MISMATCH",
          message: `Programme "${rawProgramme}" does not match selected programme "${ctx.programmeLabel}".`,
        });
        continue;
      }
      const rawBatch = batchIdx >= 0 ? (cols[batchIdx] ?? "").trim() : "";
      if (rawBatch && norm(rawBatch) !== norm(ctx.batchLabel)) {
        issues.push({
          rowNumber,
          code: "MAPPING_MISMATCH",
          message: `Batch "${rawBatch}" does not match selected batch "${ctx.batchLabel}".`,
        });
        continue;
      }
      const rawSemester = semesterIdx >= 0 ? (cols[semesterIdx] ?? "").trim() : "";
      if (rawSemester && norm(rawSemester) !== norm(ctx.semesterLabel)) {
        issues.push({
          rowNumber,
          code: "MAPPING_MISMATCH",
          message: `Semester "${rawSemester}" does not match selected semester "${ctx.semesterLabel}".`,
        });
        continue;
      }
      const rawCategory = categoryIdx >= 0 ? (cols[categoryIdx] ?? "").trim() : "";
      if (rawCategory && norm(rawCategory) !== norm(ctx.marksCategory)) {
        issues.push({
          rowNumber,
          code: "CATEGORY_MISMATCH",
          message: `Marks category "${rawCategory}" does not match selected category "${ctx.marksCategory}".`,
        });
        continue;
      }
    }

    let student = rawId ? byId.get(rawId) : undefined;
    if (!student && rawReg) student = byReg.get(rawReg.toUpperCase()) ?? undefined;
    if (!student) {
      unmatchedCount += 1;
      issues.push({
        rowNumber,
        code: "UNKNOWN_STUDENT",
        message: `Student not in this examination roster (${rawReg || rawId || "blank"}).`,
      });
      continue;
    }

    if (rawId && rawId !== student.studentProfileId) {
      issues.push({
        rowNumber,
        code: "ID_MISMATCH",
        message: "student_profile_id does not match register_number.",
      });
      continue;
    }
    if (rawReg && rawReg.toUpperCase() !== student.registerNumber.trim().toUpperCase()) {
      issues.push({
        rowNumber,
        code: "REG_MISMATCH",
        message: "register_number does not match the roster student.",
      });
      continue;
    }

    const key = student.studentProfileId;
    if (seen.has(key)) {
      duplicateKeys.push(key);
      issues.push({
        rowNumber,
        code: "DUPLICATE",
        message: `Duplicate row for ${student.registerNumber}.`,
      });
      continue;
    }
    seen.add(key);

    const entryStatus = parseStatus(rawStatus);
    if (!entryStatus) {
      issues.push({
        rowNumber,
        code: "STATUS",
        message: "attendance_status must be PRESENT, ABSENT, WITHHELD, or NOT_EVALUATED.",
      });
      continue;
    }

    let marksObtained: number | null = null;
    if (entryStatus === "PRESENT") {
      if (rawMarks === "") {
        issues.push({
          rowNumber,
          code: "MARKS_REQUIRED",
          message: "marks_obtained is required when attendance_status is PRESENT (use 0 for zero marks).",
        });
        continue;
      }
      const value = Number(rawMarks);
      if (!Number.isFinite(value)) {
        issues.push({ rowNumber, code: "MARKS_INVALID", message: "marks_obtained must be a number." });
        continue;
      }
      if (!marksWithinMaximum(value, input.maximumMarks)) {
        issues.push({
          rowNumber,
          code: "MARKS_RANGE",
          message: `marks_obtained must be between 0 and ${input.maximumMarks}.`,
        });
        continue;
      }
      marksObtained = value;
    } else if (rawMarks !== "") {
      issues.push({
        rowNumber,
        code: "MARKS_UNEXPECTED",
        message: `Clear marks_obtained when status is ${entryStatus}.`,
      });
      continue;
    }

    rows.push({
      rowNumber,
      studentProfileId: student.studentProfileId,
      registerNumber: student.registerNumber,
      studentName: rawName || student.studentName,
      entryStatus,
      marksObtained,
      remarks: rawRemarks || null,
    });
  }

  return {
    ok: issues.length === 0 && rows.length > 0,
    rows,
    issues,
    duplicateKeys,
    matchedCount: rows.length,
    unmatchedCount,
  };
}
