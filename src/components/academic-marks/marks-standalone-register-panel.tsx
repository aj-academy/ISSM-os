"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssmLoader } from "@/components/ux/issm-loader";
import {
  MARKS_REGISTER_TEMPLATE_HEADERS,
  parseMarksImportCsv,
  type MarksImportAcademicContext,
  type MarksImportIssue,
  type MarksImportParsedRow,
} from "@/lib/academic/marks-file-import";
import {
  createStandaloneMarksRegisterAction,
  loadFacultyMarksRegisterRosterAction,
  loadFacultyMarksRegisterScopesAction,
} from "@/server/actions/academic-marks";
import type {
  FacultyMarksRegisterScopeOption,
  MarksRegisterRosterStudent,
} from "@/server/services/academic-marks/register";
import {
  ACADEMIC_ASSESSMENT_TYPE_LABELS,
  ACADEMIC_ASSESSMENT_TYPES,
  type AcademicAssessmentType,
} from "@/types/academic-assessments";

export type StandaloneMarksPanelMode = "import" | "template";

async function workbookToCsvText(file: File): Promise<string> {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("EMPTY_SHEET");
  return XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName]!);
}

/**
 * Generates an Excel (.xlsx) template matching the Marks table columns.
 * Column A (`student_profile_id`) is hidden from the visible sheet while preserved
 * internally for immutable student matching during import.
 */
async function buildRegisterExcelBlob(input: {
  maximumMarks: number;
  students: MarksRegisterRosterStudent[];
  context: MarksImportAcademicContext;
}): Promise<Blob> {
  const XLSX = await import("xlsx");
  const ctx = input.context;
  const rows = [
    [...MARKS_REGISTER_TEMPLATE_HEADERS],
    ...input.students.map((s) => [
      s.studentProfileId,
      s.registerNumber,
      s.studentName,
      ctx.programmeLabel,
      ctx.sectionLabel,
      ctx.subjectLabel,
      ctx.marksCategory,
      input.maximumMarks,
      "",
      "NOT_EVALUATED",
      "",
    ]),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = [
    { hidden: true, wch: 2 }, // student_profile_id (immutable internal identifier)
    { wch: 16 }, // Register Number
    { wch: 24 }, // Student Name
    { wch: 18 }, // Programme
    { wch: 12 }, // Section
    { wch: 24 }, // Subject
    { wch: 16 }, // Marks Category
    { wch: 14 }, // Maximum Marks
    { wch: 14 }, // Marks Obtained
    { wch: 16 }, // Status
    { wch: 24 }, // Remarks
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Marks");
  const out = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  return new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function MarksStandaloneRegisterPanel({
  mode,
  onClose,
}: {
  mode: StandaloneMarksPanelMode;
  onClose: () => void;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [scopes, setScopes] = useState<FacultyMarksRegisterScopeOption[]>([]);
  const [loadingScopes, setLoadingScopes] = useState(true);
  const [scopeError, setScopeError] = useState<string | null>(null);
  const [assignmentId, setAssignmentId] = useState("");
  const [category, setCategory] = useState<AcademicAssessmentType>("INTERNAL_TEST");
  const [maximumMarks, setMaximumMarks] = useState("100");
  const [roster, setRoster] = useState<MarksRegisterRosterStudent[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [issues, setIssues] = useState<MarksImportIssue[]>([]);
  const [previewRows, setPreviewRows] = useState<MarksImportParsedRow[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    void loadFacultyMarksRegisterScopesAction().then((res) => {
      if (cancelled) return;
      setLoadingScopes(false);
      if (!res.ok) {
        setScopeError(res.message || "Assigned subjects could not be loaded.");
        return;
      }
      setScopes(res.scopes);
      if (res.scopes.length === 1) {
        setAssignmentId(res.scopes[0]!.assignmentId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedScope = useMemo(
    () => scopes.find((s) => s.assignmentId === assignmentId) ?? null,
    [scopes, assignmentId],
  );

  useEffect(() => {
    if (!assignmentId) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => {
        if (cancelled) return null;
        setLoadingRoster(true);
        setRosterError(null);
        setIssues([]);
        setPreviewRows([]);
        setFileName(null);
        return loadFacultyMarksRegisterRosterAction(assignmentId);
      })
      .then((res) => {
        if (cancelled || !res) return;
        setLoadingRoster(false);
        if (!res.ok) {
          setRoster([]);
          setRosterError(res.message || "Student roster could not be loaded.");
          return;
        }
        setRoster(res.students);
      });
    return () => {
      cancelled = true;
    };
  }, [assignmentId]);

  const parsedMax = Number(maximumMarks);
  const validMax = Number.isFinite(parsedMax) && parsedMax > 0 && parsedMax <= 1000;

  const academicContext: MarksImportAcademicContext | null = selectedScope
    ? {
        programmeLabel: selectedScope.programmeLabel,
        batchLabel: selectedScope.batchLabel,
        semesterLabel: selectedScope.semesterLabel,
        sectionLabel: selectedScope.sectionLabel,
        subjectLabel: selectedScope.subjectLabel,
        marksCategory: ACADEMIC_ASSESSMENT_TYPE_LABELS[category],
      }
    : null;

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadExcel() {
    if (!selectedScope || !academicContext || !validMax || roster.length === 0) {
      setErrorMsg("Select an assigned class & subject with enrolled students and valid maximum marks.");
      return;
    }
    setErrorMsg(null);
    startTransition(async () => {
      try {
        const blob = await buildRegisterExcelBlob({
          maximumMarks: parsedMax,
          students: roster,
          context: academicContext,
        });
        const safeSubj = selectedScope.subjectLabel.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 24);
        triggerDownload(blob, `marks-template-${safeSubj}-${category.toLowerCase()}.xlsx`);
        setStatusMsg(`Downloaded Excel template for ${roster.length} enrolled student(s).`);
      } catch {
        setErrorMsg("Excel template could not be generated.");
      }
    });
  }

  function handleDownloadRejectedRows() {
    if (issues.length === 0) return;
    const lines = [
      "row_number,code,message",
      ...issues.map((i) => `${i.rowNumber},${i.code},"${i.message.replace(/"/g, '""')}"`),
    ];
    triggerDownload(
      new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }),
      "marks-import-rejected-rows.csv",
    );
  }

  function handleFileSelected(file: File | null) {
    setFileName(null);
    setIssues([]);
    setPreviewRows([]);
    setStatusMsg(null);
    setErrorMsg(null);
    if (!file) return;
    if (!selectedScope || !academicContext || !validMax || roster.length === 0) {
      setErrorMsg("Select your authorized class, subject, category, and maximum marks before importing.");
      return;
    }
    setFileName(file.name);
    startTransition(async () => {
      try {
        const lower = file.name.toLowerCase();
        const isCsv = lower.endsWith(".csv");
        const isXlsx = lower.endsWith(".xlsx") || lower.endsWith(".xls");
        if (!isCsv && !isXlsx) {
          setErrorMsg("Upload an Excel (.xlsx) or CSV (.csv) file.");
          return;
        }
        const text = isCsv ? await file.text() : await workbookToCsvText(file);
        const preview = parseMarksImportCsv({
          text,
          maximumMarks: parsedMax,
          students: roster,
          academicContext,
        });
        setIssues(preview.issues);
        setPreviewRows(preview.rows);
        if (!preview.ok) {
          setErrorMsg(
            `${preview.issues.length} validation issue(s) found. Download rejected rows, fix them, and re-upload.`,
          );
        } else {
          setStatusMsg(
            `Preview ready: ${preview.rows.length} validated row(s). Confirm to save as Draft.`,
          );
        }
      } catch {
        setErrorMsg("File could not be read. Use the downloaded Excel template.");
      }
    });
  }

  function handleConfirmImport() {
    if (!selectedScope || previewRows.length === 0 || issues.length > 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const registerTitle = `${selectedScope.subjectLabel} · ${ACADEMIC_ASSESSMENT_TYPE_LABELS[category]}`;
    startTransition(async () => {
      const res = await createStandaloneMarksRegisterAction({
        assignmentId: selectedScope.assignmentId,
        title: registerTitle,
        assessmentType: category,
        maximumMarks: parsedMax,
        entries: previewRows.map((r) => ({
          studentProfileId: r.studentProfileId,
          entryStatus: r.entryStatus,
          marksObtained: r.marksObtained,
          remarks: r.remarks,
        })),
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setStatusMsg(`Saved ${previewRows.length} imported marks row(s) as Draft.`);
      router.push(`/academics/faculty/marks/${res.assessmentId}`);
      router.refresh();
    });
  }

  return (
    <div
      className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-white p-4"
      data-marks-standalone={mode}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--issm-line)] pb-2.5">
        <p className="m-0 text-[14px] font-semibold text-[var(--issm-ink)]">
          {mode === "template" ? "Download Excel Template" : "Import Marks"}
        </p>
        <Button type="button" size="compact" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>

      {loadingScopes ? (
        <IssmLoader variant="inline" label="Loading your assigned classes…" />
      ) : scopeError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {scopeError}
        </p>
      ) : scopes.length === 0 ? (
        <p className="text-[13px] text-[var(--issm-muted)]">
          No active subject teaching assignments were found for your account.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-[12px] sm:col-span-2">
            <span className="mb-1 block font-medium text-[var(--issm-muted)]">
              Authorized Class &amp; Subject
            </span>
            <select
              value={assignmentId}
              onChange={(e) => setAssignmentId(e.target.value)}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2.5 text-[13px]"
            >
              <option value="">Select programme · batch · semester · section · subject…</option>
              {scopes.map((s) => (
                <option key={s.assignmentId} value={s.assignmentId}>
                  {s.programmeLabel} · {s.batchLabel} · {s.semesterLabel} · Sec {s.sectionLabel} ·{" "}
                  {s.subjectLabel}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[12px]">
            <span className="mb-1 block font-medium text-[var(--issm-muted)]">Marks Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as AcademicAssessmentType)}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2.5 text-[13px]"
            >
              {ACADEMIC_ASSESSMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACADEMIC_ASSESSMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[12px]">
            <span className="mb-1 block font-medium text-[var(--issm-muted)]">Maximum Marks</span>
            <input
              type="number"
              min={1}
              max={1000}
              step="0.5"
              value={maximumMarks}
              onChange={(e) => setMaximumMarks(e.target.value)}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2.5 text-[13px]"
            />
          </label>
        </div>
      )}

      {loadingRoster ? <IssmLoader variant="inline" label="Loading authorized roster…" /> : null}
      {rosterError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {rosterError}
        </p>
      ) : null}

      {selectedScope && !loadingRoster && roster.length > 0 ? (
        <div className="space-y-3 border-t border-[var(--issm-line)] pt-3">
          <p className="m-0 text-[12px] text-[var(--issm-muted)]">
            Roster: <strong className="text-[var(--issm-ink)]">{roster.length}</strong> active
            student{roster.length === 1 ? "" : "s"} · {selectedScope.programmeLabel} · Section{" "}
            {selectedScope.sectionLabel} · {selectedScope.subjectLabel}
          </p>

          {mode === "template" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="compact"
                disabled={pending || !validMax}
                onClick={handleDownloadExcel}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Download Excel Template (.xlsx)
              </Button>
            </div>
          ) : (
            <div className="space-y-3 rounded-md border border-dashed border-[var(--issm-line)] bg-[#f9fafc] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Upload className="h-4 w-4 text-[var(--issm-muted)]" aria-hidden />
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
                  className="text-[13px]"
                />
                {fileName ? (
                  <span className="text-[12px] text-[var(--issm-muted)]">{fileName}</span>
                ) : null}
              </div>

              {issues.length > 0 ? (
                <div className="space-y-2 rounded-md border border-destructive/30 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold text-destructive">
                      {issues.length} validation error(s)
                    </p>
                    <Button
                      type="button"
                      size="compact"
                      variant="outline"
                      onClick={handleDownloadRejectedRows}
                    >
                      Download Rejected Rows (CSV)
                    </Button>
                  </div>
                  <ul className="max-h-40 space-y-1 overflow-y-auto text-[12px] text-destructive">
                    {issues.slice(0, 25).map((issue, i) => (
                      <li key={`${issue.rowNumber}-${issue.code}-${i}`}>
                        Row {issue.rowNumber} [{issue.code}]: {issue.message}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {previewRows.length > 0 && issues.length === 0 ? (
                <div className="space-y-2">
                  <div className="max-h-56 overflow-auto rounded-md border border-[var(--issm-line)] bg-white">
                    <table className="w-full text-left text-[12px]">
                      <thead className="bg-slate-50 text-[var(--issm-muted)]">
                        <tr>
                          <th className="px-2.5 py-1.5">Register Number</th>
                          <th className="px-2.5 py-1.5">Student Name</th>
                          <th className="px-2.5 py-1.5">Marks / {parsedMax}</th>
                          <th className="px-2.5 py-1.5">Status</th>
                          <th className="px-2.5 py-1.5">Remarks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewRows.slice(0, 30).map((r) => (
                          <tr key={r.studentProfileId} className="border-t border-[var(--issm-line)]">
                            <td className="px-2.5 py-1.5">{r.registerNumber}</td>
                            <td className="px-2.5 py-1.5 font-medium">{r.studentName}</td>
                            <td className="px-2.5 py-1.5">
                              {r.marksObtained == null ? "—" : r.marksObtained}
                            </td>
                            <td className="px-2.5 py-1.5">{r.entryStatus}</td>
                            <td className="px-2.5 py-1.5">{r.remarks || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Button type="button" size="compact" disabled={pending} onClick={handleConfirmImport}>
                    {pending ? "Saving Draft…" : `Confirm & Save ${previewRows.length} Row(s)`}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {statusMsg ? (
        <p role="status" className="text-[13px] font-medium text-emerald-800">
          {statusMsg}
        </p>
      ) : null}
      {errorMsg ? (
        <p role="alert" className="text-[13px] text-destructive">
          {errorMsg}
        </p>
      ) : null}
    </div>
  );
}
