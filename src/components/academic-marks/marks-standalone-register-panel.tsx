"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssmLoader } from "@/components/ux/issm-loader";
import {
  buildMarksImportTemplateCsv,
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
import type { AcademicMarkEntryStatus } from "@/types/academic-marks";

export type StandaloneMarksPanelMode = "enter" | "import" | "template";

async function workbookToCsvText(file: File): Promise<string> {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("EMPTY_SHEET");
  return XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName]!);
}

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
      ctx.batchLabel,
      ctx.semesterLabel,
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
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Marks");
  const out = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  return new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function MarksStandaloneRegisterPanel({
  initialMode = "enter",
  onClose,
}: {
  initialMode?: StandaloneMarksPanelMode;
  onClose: () => void;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<StandaloneMarksPanelMode>(initialMode);
  const [scopes, setScopes] = useState<FacultyMarksRegisterScopeOption[]>([]);
  const [loadingScopes, setLoadingScopes] = useState(true);
  const [scopeError, setScopeError] = useState<string | null>(null);
  const [assignmentId, setAssignmentId] = useState("");
  const [category, setCategory] = useState<AcademicAssessmentType>("INTERNAL_TEST");
  const [title, setTitle] = useState("");
  const [maximumMarks, setMaximumMarks] = useState("100");
  const [roster, setRoster] = useState<MarksRegisterRosterStudent[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  // Manual entry state
  const [manualEntries, setManualEntries] = useState<
    Record<string, { status: AcademicMarkEntryStatus; marks: string; remarks: string }>
  >({});

  // File import state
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
    if (!assignmentId) {
      return;
    }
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
        const init: Record<
          string,
          { status: AcademicMarkEntryStatus; marks: string; remarks: string }
        > = {};
        for (const s of res.students) {
          init[s.studentProfileId] = { status: "PRESENT", marks: "", remarks: "" };
        }
        setManualEntries(init);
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
      setErrorMsg("Select an assigned class & subject with enrolled students and valid maximum marks first.");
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
        setStatusMsg(`Downloaded Excel template for ${roster.length} enrolled students.`);
      } catch {
        setErrorMsg("Excel template could not be generated.");
      }
    });
  }

  function handleDownloadCsv() {
    if (!selectedScope || !academicContext || !validMax || roster.length === 0) {
      setErrorMsg("Select an assigned class & subject with enrolled students first.");
      return;
    }
    const csv = buildMarksImportTemplateCsv({
      maximumMarks: parsedMax,
      students: roster,
      academicContext,
    });
    const safeSubj = selectedScope.subjectLabel.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 24);
    triggerDownload(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
      `marks-template-${safeSubj}-${category.toLowerCase()}.csv`,
    );
    setStatusMsg(`Downloaded CSV template for ${roster.length} enrolled students.`);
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
            `Preview ready: ${preview.rows.length} validated student row(s). Click Confirm & Save Draft to record.`,
          );
        }
      } catch {
        setErrorMsg("The uploaded file could not be read. Use the downloaded Excel or CSV template.");
      }
    });
  }

  function effectiveTitle() {
    if (title.trim().length >= 2) return title.trim();
    if (!selectedScope) return "";
    return `${selectedScope.subjectLabel} — ${ACADEMIC_ASSESSMENT_TYPE_LABELS[category]}`;
  }

  function handleConfirmImport() {
    if (!selectedScope || previewRows.length === 0 || issues.length > 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    startTransition(async () => {
      const res = await createStandaloneMarksRegisterAction({
        assignmentId: selectedScope.assignmentId,
        title: effectiveTitle(),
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
      setStatusMsg(
        `Saved ${previewRows.length} imported marks rows as Draft. Opening marks workspace…`,
      );
      router.push(`/academics/faculty/marks/${res.assessmentId}`);
      router.refresh();
    });
  }

  function handleSaveManual() {
    if (!selectedScope || !validMax || roster.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const entries: Array<{
      studentProfileId: string;
      entryStatus: AcademicMarkEntryStatus;
      marksObtained: number | null;
      remarks: string | null;
    }> = [];
    for (const s of roster) {
      const row = manualEntries[s.studentProfileId] ?? {
        status: "NOT_EVALUATED" as AcademicMarkEntryStatus,
        marks: "",
        remarks: "",
      };
      const rawMarks = row.marks.trim();
      if (row.status === "PRESENT" && rawMarks !== "") {
        const num = Number(rawMarks);
        if (!Number.isFinite(num) || num < 0 || num > parsedMax) {
          setErrorMsg(
            `Invalid marks for ${s.studentName} (${s.registerNumber}): must be between 0 and ${parsedMax}.`,
          );
          return;
        }
        entries.push({
          studentProfileId: s.studentProfileId,
          entryStatus: "PRESENT",
          marksObtained: num,
          remarks: row.remarks.trim() || null,
        });
      } else {
        entries.push({
          studentProfileId: s.studentProfileId,
          entryStatus: rawMarks === "" && row.status === "PRESENT" ? "NOT_EVALUATED" : row.status,
          marksObtained: null,
          remarks: row.remarks.trim() || null,
        });
      }
    }

    startTransition(async () => {
      const res = await createStandaloneMarksRegisterAction({
        assignmentId: selectedScope.assignmentId,
        title: effectiveTitle(),
        assessmentType: category,
        maximumMarks: parsedMax,
        entries,
      });
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      setStatusMsg("Marks draft saved. Opening marks workspace for Submit / Review…");
      router.push(`/academics/faculty/marks/${res.assessmentId}`);
      router.refresh();
    });
  }

  return (
    <div
      className="space-y-4 rounded-lg border border-[var(--issm-line)] bg-white p-4"
      data-marks-standalone="true"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--issm-line)] pb-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--issm-ink)]">
            Independent Marks Register &amp; Excel Import
          </h2>
          <p className="text-[12px] text-[var(--issm-muted)]">
            Select your authorized class, subject, and marks category to download the Excel
            template, import marks, or enter marks directly — no Assessment setup required.
          </p>
        </div>
        <Button type="button" size="compact" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Marks workflow mode">
        <Button
          type="button"
          size="compact"
          variant={mode === "enter" ? "default" : "outline"}
          onClick={() => setMode("enter")}
        >
          Enter Marks
        </Button>
        <Button
          type="button"
          size="compact"
          variant={mode === "import" ? "default" : "outline"}
          onClick={() => setMode("import")}
        >
          <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Import Marks
        </Button>
        <Button
          type="button"
          size="compact"
          variant={mode === "template" ? "default" : "outline"}
          onClick={() => setMode("template")}
        >
          <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Download Excel Template
        </Button>
      </div>

      {loadingScopes ? (
        <IssmLoader variant="inline" label="Loading your assigned subjects…" />
      ) : scopeError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {scopeError}
        </p>
      ) : scopes.length === 0 ? (
        <p className="text-[13px] text-[var(--issm-muted)]">
          No active subject teaching assignments were found for your account. Contact Academics Admin
          to assign your teaching sections and subjects.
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
          <label className="block text-[12px] sm:col-span-2">
            <span className="mb-1 block font-medium text-[var(--issm-muted)]">
              Examination / Marks Register Title (optional — auto-filled if blank)
            </span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                selectedScope
                  ? `${selectedScope.subjectLabel} — ${ACADEMIC_ASSESSMENT_TYPE_LABELS[category]}`
                  : "e.g. Internal Assessment 1"
              }
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2.5 text-[13px]"
            />
          </label>
        </div>
      )}

      {loadingRoster ? <IssmLoader variant="inline" label="Loading authorized student roster…" /> : null}
      {rosterError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {rosterError}
        </p>
      ) : null}

      {selectedScope && !loadingRoster && roster.length > 0 ? (
        <div className="space-y-3 border-t border-[var(--issm-line)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] text-[var(--issm-muted)]">
              Authorized roster: <strong className="text-[var(--issm-ink)]">{roster.length}</strong>{" "}
              active student{roster.length === 1 ? "" : "s"} in {selectedScope.programmeLabel} ·{" "}
              {selectedScope.batchLabel} · {selectedScope.semesterLabel} · Section{" "}
              {selectedScope.sectionLabel} ({selectedScope.subjectLabel})
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending || !validMax}
                onClick={handleDownloadExcel}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Download Excel Template (.xlsx)
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending || !validMax}
                onClick={handleDownloadCsv}
              >
                Download CSV Template
              </Button>
            </div>
          </div>

          {mode === "import" ? (
            <div className="space-y-3 rounded-md border border-dashed border-[var(--issm-line)] bg-[#f9fafc] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
                  className="text-[13px]"
                />
                {fileName ? (
                  <span className="text-[12px] text-[var(--issm-muted)]">Selected: {fileName}</span>
                ) : null}
              </div>

              {issues.length > 0 ? (
                <div className="space-y-2 rounded-md border border-destructive/30 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold text-destructive">
                      {issues.length} row-level validation error(s)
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
                          <th className="px-2.5 py-1.5">Reg No</th>
                          <th className="px-2.5 py-1.5">Student</th>
                          <th className="px-2.5 py-1.5">Status</th>
                          <th className="px-2.5 py-1.5">Marks / {parsedMax}</th>
                          <th className="px-2.5 py-1.5">Remarks</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewRows.slice(0, 30).map((r) => (
                          <tr key={r.studentProfileId} className="border-t border-[var(--issm-line)]">
                            <td className="px-2.5 py-1.5">{r.registerNumber}</td>
                            <td className="px-2.5 py-1.5 font-medium">{r.studentName}</td>
                            <td className="px-2.5 py-1.5">{r.entryStatus}</td>
                            <td className="px-2.5 py-1.5">
                              {r.marksObtained == null ? "—" : r.marksObtained}
                            </td>
                            <td className="px-2.5 py-1.5">{r.remarks || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Button
                    type="button"
                    size="compact"
                    disabled={pending}
                    onClick={handleConfirmImport}
                  >
                    {pending ? "Saving Draft…" : `Confirm & Save ${previewRows.length} Marks Rows`}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : mode === "enter" ? (
            <div className="space-y-3">
              <div className="max-h-72 overflow-auto rounded-md border border-[var(--issm-line)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-slate-50 text-[12px] text-[var(--issm-muted)]">
                    <tr>
                      <th className="px-3 py-2">Register No</th>
                      <th className="px-3 py-2">Student Name</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Marks (Max {validMax ? parsedMax : "—"})</th>
                      <th className="px-3 py-2">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roster.map((student) => {
                      const row = manualEntries[student.studentProfileId] ?? {
                        status: "PRESENT" as AcademicMarkEntryStatus,
                        marks: "",
                        remarks: "",
                      };
                      return (
                        <tr key={student.studentProfileId} className="border-t border-[var(--issm-line)]">
                          <td className="px-3 py-1.5 whitespace-nowrap">{student.registerNumber}</td>
                          <td className="px-3 py-1.5 font-medium">{student.studentName}</td>
                          <td className="px-3 py-1.5">
                            <select
                              value={row.status}
                              onChange={(e) =>
                                setManualEntries((prev) => ({
                                  ...prev,
                                  [student.studentProfileId]: {
                                    ...row,
                                    status: e.target.value as AcademicMarkEntryStatus,
                                  },
                                }))
                              }
                              className="h-8 rounded border border-[var(--issm-line)] bg-white px-2 text-[12px]"
                            >
                              <option value="PRESENT">Present</option>
                              <option value="ABSENT">Absent</option>
                              <option value="WITHHELD">Withheld</option>
                              <option value="NOT_EVALUATED">Not Evaluated</option>
                            </select>
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="number"
                              min={0}
                              max={validMax ? parsedMax : 1000}
                              step="0.5"
                              disabled={row.status !== "PRESENT"}
                              value={row.status === "PRESENT" ? row.marks : ""}
                              onChange={(e) =>
                                setManualEntries((prev) => ({
                                  ...prev,
                                  [student.studentProfileId]: { ...row, marks: e.target.value },
                                }))
                              }
                              className="h-8 w-24 rounded border border-[var(--issm-line)] bg-white px-2 text-[13px] disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={row.remarks}
                              onChange={(e) =>
                                setManualEntries((prev) => ({
                                  ...prev,
                                  [student.studentProfileId]: { ...row, remarks: e.target.value },
                                }))
                              }
                              placeholder="Optional remarks"
                              className="h-8 w-full min-w-[140px] rounded border border-[var(--issm-line)] bg-white px-2 text-[12px]"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end">
                <Button type="button" size="compact" disabled={pending || !validMax} onClick={handleSaveManual}>
                  {pending ? "Saving Draft…" : "Save Marks Draft & Open Workflow"}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-[var(--issm-muted)]">
              Use the <strong>Download Excel Template (.xlsx)</strong> button above to generate a
              pre-filled workbook for this roster, enter marks offline, then switch to{" "}
              <strong>Import Marks</strong> to validate and upload.
            </p>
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
