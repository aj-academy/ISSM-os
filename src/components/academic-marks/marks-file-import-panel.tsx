"use client";

import { useRef, useState, useTransition } from "react";
import { FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssmLoader } from "@/components/ux/issm-loader";
import {
  buildMarksImportTemplateCsv,
  parseMarksImportCsv,
  type MarksImportIssue,
  type MarksImportParsedRow,
} from "@/lib/academic/marks-file-import";
import type { AcademicMarkEntryStatus } from "@/types/academic-marks";

type RosterStudent = {
  studentProfileId: string;
  registerNumber: string;
  studentName: string;
};

async function workbookToCsvText(file: File): Promise<string> {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("EMPTY_SHEET");
  const sheet = workbook.Sheets[sheetName];
  return XLSX.utils.sheet_to_csv(sheet);
}

async function buildExcelTemplateBlob(input: {
  maximumMarks: number;
  students: RosterStudent[];
}): Promise<Blob> {
  const XLSX = await import("xlsx");
  const rows = [
    [
      "student_profile_id",
      "register_number",
      "student_name",
      "maximum_marks",
      "marks_obtained",
      "attendance_status",
      "remarks",
    ],
    ...input.students.map((s) => [
      s.studentProfileId,
      s.registerNumber,
      s.studentName,
      input.maximumMarks,
      "",
      "NOT_EVALUATED",
      "",
    ]),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Marks");
  const out = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  return new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function MarksFileImportPanel({
  assessmentId,
  assessmentTitle,
  maximumMarks,
  students,
  disabled,
  onApply,
}: {
  assessmentId: string;
  assessmentTitle: string;
  maximumMarks: number;
  students: RosterStudent[];
  disabled?: boolean;
  onApply: (rows: Array<{
    studentProfileId: string;
    entryStatus: AcademicMarkEntryStatus;
    marksObtained: number | null;
    remarks: string | null;
  }>) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<number | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [issues, setIssues] = useState<MarksImportIssue[]>([]);
  const [previewRows, setPreviewRows] = useState<MarksImportParsedRow[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function downloadCsvTemplate() {
    const csv = buildMarksImportTemplateCsv({ maximumMarks, students });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `marks-template-${assessmentId.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadExcelTemplate() {
    startTransition(async () => {
      try {
        const blob = await buildExcelTemplateBlob({ maximumMarks, students });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `marks-template-${assessmentId.slice(0, 8)}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        setError("Excel template could not be generated.");
      }
    });
  }

  function downloadErrorReport() {
    if (issues.length === 0) return;
    const lines = [
      "row_number,code,message",
      ...issues.map((i) => `${i.rowNumber},${i.code},"${i.message.replace(/"/g, '""')}"`),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `marks-import-errors-${assessmentId.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function clearFile() {
    setFileName(null);
    setFileSize(null);
    setProgress(null);
    setIssues([]);
    setPreviewRows([]);
    setMessage(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function onFileChange(file: File | null) {
    clearFile();
    if (!file) return;
    setFileName(file.name);
    setFileSize(file.size);
    setProgress(10);
    startTransition(async () => {
      try {
        const lower = file.name.toLowerCase();
        const isCsv = lower.endsWith(".csv");
        const isXlsx = lower.endsWith(".xlsx") || lower.endsWith(".xls");
        if (!isCsv && !isXlsx) {
          setError("Upload an Excel (.xlsx) or CSV file.");
          setProgress(null);
          return;
        }
        setProgress(40);
        const text = isXlsx ? await workbookToCsvText(file) : await file.text();
        setProgress(70);
        const preview = parseMarksImportCsv({
          text,
          maximumMarks,
          students,
        });
        setProgress(100);
        setIssues(preview.issues);
        setPreviewRows(preview.rows);
        if (!preview.ok) {
          setError(
            preview.issues[0]?.message ??
              "Import validation failed. Download the error report and fix the file.",
          );
          return;
        }
        setMessage(
          `Preview ready: ${preview.matchedCount} student row(s) for “${assessmentTitle}”. Confirm to load into the marks grid, then Save draft.`,
        );
      } catch {
        setError("Could not read the uploaded file.");
        setProgress(null);
      }
    });
  }

  return (
    <section
      className="space-y-3 rounded-md border border-[var(--issm-line)] bg-white p-3"
      data-marks-import-panel="true"
    >
      <div>
        <h3 className="text-[13px] font-semibold text-[var(--issm-ink)]">
          Physical examination marks import
        </h3>
        <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
          Download the roster template for this examination, enter marks offline, then import Excel
          or CSV. Results still follow Submit → Lock → Publish.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="compact"
          variant="outline"
          disabled={disabled || pending}
          data-marks-action="download-excel-template"
          onClick={downloadExcelTemplate}
        >
          Download Excel Template
        </Button>
        <Button
          type="button"
          size="compact"
          variant="outline"
          disabled={disabled || pending}
          data-marks-action="download-csv-template"
          onClick={downloadCsvTemplate}
        >
          Download CSV Template
        </Button>
        <Button
          type="button"
          size="compact"
          disabled={disabled || pending}
          data-marks-action="import-excel-csv"
          onClick={() => inputRef.current?.click()}
        >
          <FolderOpen className="mr-1.5 h-4 w-4" aria-hidden />
          Import Excel / CSV
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          className="sr-only"
          disabled={disabled || pending}
          onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
        />
        {fileName ? (
          <Button type="button" size="compact" variant="ghost" disabled={pending} onClick={clearFile}>
            Remove file
          </Button>
        ) : null}
      </div>
      {fileName ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          {fileName}
          {fileSize != null ? ` · ${(fileSize / 1024).toFixed(1)} KB` : ""}
          {progress != null ? ` · ${progress}%` : ""}
        </p>
      ) : null}
      {pending ? <IssmLoader variant="inline" label="Validating import…" /> : null}
      {error ? <p className="text-[12px] text-destructive">{error}</p> : null}
      {message ? <p className="text-[12px] text-[var(--issm-muted)]">{message}</p> : null}
      {issues.length > 0 ? (
        <div className="space-y-2">
          <p className="text-[12px] font-medium text-destructive">{issues.length} row-level issue(s)</p>
          <ul className="max-h-28 overflow-auto text-[12px] text-[var(--issm-muted)]">
            {issues.slice(0, 8).map((issue) => (
              <li key={`${issue.rowNumber}-${issue.code}-${issue.message}`}>
                Row {issue.rowNumber}: {issue.message}
              </li>
            ))}
          </ul>
          <Button type="button" size="compact" variant="outline" onClick={downloadErrorReport}>
            Download error report
          </Button>
        </div>
      ) : null}
      {previewRows.length > 0 && issues.length === 0 ? (
        <Button
          type="button"
          size="compact"
          disabled={disabled || pending}
          data-marks-action="apply-import-preview"
          onClick={() =>
            onApply(
              previewRows.map((row) => ({
                studentProfileId: row.studentProfileId,
                entryStatus: row.entryStatus,
                marksObtained: row.marksObtained,
                remarks: row.remarks,
              })),
            )
          }
        >
          Load preview into marks grid
        </Button>
      ) : null}
    </section>
  );
}
