"use client";

import { useMemo, useState } from "react";
import { AssessmentField, assessmentInputClass } from "@/components/academic-assessments/assessment-field";
import { Button } from "@/components/ui/button";
import {
  applyQuestionKind,
  ASSESSMENT_QUESTION_KIND_LABELS,
  ASSESSMENT_QUESTION_KINDS,
  questionKindOf,
  type AssessmentQuestionKind,
} from "@/lib/admissions/assessment-center";
import {
  QUESTION_IMPORT_HEADERS,
  previewQuestionImport,
  questionImportCsvTemplate,
  questionMarksTotal,
  recordsFromCsvText,
  validateGoogleFormsUrl,
  type CreateQuestionDraft,
  type CreateQuestionMethod,
  type QuestionImportPreview,
} from "@/lib/academic/assessment-question-import";
import type { AcademicAssessmentQuestion } from "@/lib/academic/assessment-questions";

const MAX_SPREADSHEET_BYTES = 2 * 1024 * 1024;
const MAX_PDF_BYTES = 8 * 1024 * 1024;

function blankQuestion(index: number): AcademicAssessmentQuestion {
  return {
    question_type: "SINGLE_CHOICE",
    prompt: "",
    options: ["A", "B", "C", "D"],
    correct_answer: ["A"],
    marks: 1,
    negative_marks: 0,
    sort_order: index,
  };
}

export function CreateAssessmentQuestionSection({
  disabled,
  maximumMarks,
  value,
  onChange,
}: {
  disabled?: boolean;
  maximumMarks: string;
  value: CreateQuestionDraft;
  onChange: (next: CreateQuestionDraft) => void;
}) {
  const [preview, setPreview] = useState<QuestionImportPreview | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const formsCheck = useMemo(
    () => (value.googleFormUrl.trim() ? validateGoogleFormsUrl(value.googleFormUrl) : null),
    [value.googleFormUrl],
  );
  const total = questionMarksTotal(value.questions.filter((question) => question.prompt.trim()));
  const maximum = Number(maximumMarks);

  function setMethod(method: CreateQuestionMethod) {
    if (method === value.method) return;
    onChange({ ...value, method });
  }

  function downloadCsv() {
    const blob = new Blob([questionImportCsvTemplate()], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "issm-academic-questions.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function downloadExcel() {
    const ExcelJS = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Questions");
    sheet.addRow([...QUESTION_IMPORT_HEADERS]);
    sheet.addRow(["Q1", "SINGLE_CHOICE", "What is 2 + 2?", "3", "4", "5", "6", "B", 1, "Four."]);
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "issm-academic-questions.xlsx";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function onSpreadsheet(file: File | undefined) {
    setFileError(null);
    setPreview(null);
    if (!file) return;
    const name = file.name.toLowerCase();
    if (!name.endsWith(".csv") && !name.endsWith(".xlsx") && !name.endsWith(".xls")) {
      setFileError("Upload a .csv, .xlsx, or .xls file.");
      return;
    }
    if (file.size > MAX_SPREADSHEET_BYTES) {
      setFileError("Spreadsheet must be 2 MB or smaller.");
      return;
    }
    let records: Record<string, string>[] = [];
    if (name.endsWith(".csv")) {
      records = recordsFromCsvText(await file.text());
    } else {
      const XLSX = await import("xlsx");
      const book = XLSX.read(await file.arrayBuffer(), { type: "array", cellFormula: false, cellHTML: false });
      const sheet = book.Sheets[book.SheetNames[0] ?? ""];
      records = sheet ? (XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false }) as Record<string, string>[]) : [];
      records = records.map((row) => {
        const next: Record<string, string> = {};
        for (const [key, cell] of Object.entries(row)) {
          next[key.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")] = String(cell ?? "").trim();
        }
        return next;
      });
    }
    const nextPreview = previewQuestionImport(records);
    setPreview(nextPreview);
    onChange({ ...value, importIssueCount: nextPreview.issues.length, pdfFileName: null });
  }

  function onPdf(file: File | undefined) {
    setFileError(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setFileError("Question papers must be PDF files.");
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setFileError("PDF must be 8 MB or smaller.");
      return;
    }
    onChange({ ...value, pdfFileName: file.name, questions: [], importIssueCount: 0 });
    setPreview(null);
    setFileError("PDF attached for this draft. It is not auto-graded. Faculty enter marks after students use the paper.");
  }

  return (
    <fieldset
      className="space-y-3 rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] p-3"
      disabled={disabled}
      data-question-section="create"
    >
      <legend className="px-1 text-[13px] font-semibold text-[var(--issm-ink)]">
        Questions &amp; Assessment Method
      </legend>
      <p className="text-[12px] text-[var(--issm-muted)]">
        Switching method keeps the other method&apos;s entries on this form until you save.
      </p>
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Questions and assessment method">
        {(
          [
            ["upload", "Upload Questions"],
            ["google", "Google Forms Link"],
            ["native", "Create Questions Manually"],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            type="button"
            size="compact"
            variant={value.method === id ? "default" : "outline"}
            aria-pressed={value.method === id}
            onClick={() => setMethod(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      {value.method === "upload" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="compact" variant="outline" onClick={() => void downloadExcel()}>
              Download Excel template
            </Button>
            <Button type="button" size="compact" variant="outline" onClick={downloadCsv}>
              Download CSV template
            </Button>
          </div>
          <label className="block text-[12px] text-[var(--issm-muted)]">
            Excel or CSV
            <input
              type="file"
              accept=".xlsx,.xls,.csv,text/csv"
              data-question-file="spreadsheet"
              className="mt-1 block w-full text-[13px]"
              onChange={(event) => void onSpreadsheet(event.target.files?.[0])}
            />
          </label>
          <label className="block text-[12px] text-[var(--issm-muted)]">
            PDF question paper
            <input
              type="file"
              accept="application/pdf,.pdf"
              data-question-file="pdf"
              className="mt-1 block w-full text-[13px]"
              onChange={(event) => onPdf(event.target.files?.[0])}
            />
          </label>
          {fileError ? <p className="text-[13px]">{fileError}</p> : null}
          {value.pdfFileName ? <p className="text-[13px]">Paper: {value.pdfFileName}</p> : null}
          {preview ? (
            <div className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3" data-import-preview="true">
              <p className="text-[13px]">
                {preview.questions.length} valid questions · {preview.totalMarks} marks
                {Number.isFinite(maximum) ? ` · assessment maximum ${maximum}` : ""}
                {preview.issues.length ? ` · ${preview.issues.length} row errors` : ""}
              </p>
              {preview.issues.length ? (
                <ul className="list-disc pl-4 text-[12px] text-destructive">
                  {preview.issues.slice(0, 8).map((issue) => (
                    <li key={`${issue.row}-${issue.message}`}>
                      {issue.row ? `Row ${issue.row}: ` : ""}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              <Button
                type="button"
                size="compact"
                disabled={preview.questions.length === 0 || preview.issues.length > 0}
                onClick={() =>
                  onChange({
                    ...value,
                    questions: preview.questions,
                    importIssueCount: preview.issues.length,
                    pdfFileName: null,
                  })
                }
              >
                Confirm import
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {value.method === "google" ? (
        <div className="space-y-2">
          <AssessmentField id="google-form-url" label="Google Forms URL">
            <input
              id="google-form-url"
              type="url"
              value={value.googleFormUrl}
              placeholder="https://docs.google.com/forms/..."
              className={assessmentInputClass}
              onChange={(event) => onChange({ ...value, googleFormUrl: event.target.value })}
            />
          </AssessmentField>
          {formsCheck && !formsCheck.ok ? (
            <p className="text-[13px] text-destructive" role="alert">
              {formsCheck.message}
            </p>
          ) : null}
          <p className="text-[12px] text-[var(--issm-muted)]">
            Students see Open Google Form. Opening the link is not a completed attempt and does not create marks.
          </p>
        </div>
      ) : null}

      {value.method === "native" ? (
        <div className="space-y-3">
          {value.questions.map((question, index) => (
            <div key={`create-q-${index}`} className="grid gap-2 rounded border border-[var(--issm-line)] bg-white p-3 md:grid-cols-2">
              <AssessmentField id={`create-prompt-${index}`} label="Question text" className="md:col-span-2" required>
                <input
                  id={`create-prompt-${index}`}
                  className={assessmentInputClass}
                  value={question.prompt}
                  onChange={(event) => {
                    const questions = [...value.questions];
                    questions[index] = { ...question, prompt: event.target.value };
                    onChange({ ...value, questions });
                  }}
                />
              </AssessmentField>
              <AssessmentField id={`create-type-${index}`} label="Question type">
                <select
                  id={`create-type-${index}`}
                  className={assessmentInputClass}
                  value={questionKindOf(question)}
                  onChange={(event) => {
                    const questions = [...value.questions];
                    questions[index] = applyQuestionKind(question, event.target.value as AssessmentQuestionKind);
                    onChange({ ...value, questions });
                  }}
                >
                  {ASSESSMENT_QUESTION_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {ASSESSMENT_QUESTION_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </AssessmentField>
              <AssessmentField id={`create-marks-${index}`} label="Marks">
                <input
                  id={`create-marks-${index}`}
                  type="number"
                  min="0"
                  className={assessmentInputClass}
                  value={question.marks ?? 1}
                  onChange={(event) => {
                    const questions = [...value.questions];
                    questions[index] = { ...question, marks: Number(event.target.value) };
                    onChange({ ...value, questions });
                  }}
                />
              </AssessmentField>
              <AssessmentField id={`create-options-${index}`} label="Answer options (comma-separated)" className="md:col-span-2">
                <input
                  id={`create-options-${index}`}
                  className={assessmentInputClass}
                  value={(question.options ?? []).map(String).join(", ")}
                  onChange={(event) => {
                    const questions = [...value.questions];
                    questions[index] = {
                      ...question,
                      options: event.target.value.split(",").map((part) => part.trim()).filter(Boolean),
                    };
                    onChange({ ...value, questions });
                  }}
                />
              </AssessmentField>
              <AssessmentField id={`create-answer-${index}`} label="Correct answer" className="md:col-span-2">
                <input
                  id={`create-answer-${index}`}
                  className={assessmentInputClass}
                  value={(question.correct_answer ?? []).map(String).join(", ")}
                  onChange={(event) => {
                    const questions = [...value.questions];
                    questions[index] = {
                      ...question,
                      correct_answer: event.target.value.split(",").map((part) => part.trim()).filter(Boolean),
                    };
                    onChange({ ...value, questions });
                  }}
                />
              </AssessmentField>
              <div className="md:col-span-2">
                <Button
                  type="button"
                  size="compact"
                  variant="ghost"
                  onClick={() =>
                    onChange({
                      ...value,
                      questions:
                        value.questions.length <= 1
                          ? [blankQuestion(0)]
                          : value.questions.filter((_, item) => item !== index),
                    })
                  }
                >
                  Delete
                </Button>
              </div>
            </div>
          ))}
          <Button
            type="button"
            size="compact"
            variant="outline"
            onClick={() => onChange({ ...value, questions: [...value.questions, blankQuestion(value.questions.length)] })}
          >
            Add Question
          </Button>
          {value.questions.some((question) => question.prompt.trim()) ? (
            <p className="text-[12px] text-[var(--issm-muted)]" data-question-preview="true">
              Preview: {value.questions.filter((question) => question.prompt.trim()).length} question(s), {total} marks.
            </p>
          ) : null}
        </div>
      ) : null}

      {value.questions.some((question) => question.prompt.trim()) ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          Staged questions stay on this form if saving fails. They are stored only after the assessment draft is created.
        </p>
      ) : null}
    </fieldset>
  );
}

export function emptyCreateQuestionDraft(): CreateQuestionDraft {
  return {
    method: "native",
    questions: [blankQuestion(0)],
    googleFormUrl: "",
    pdfFileName: null,
    importIssueCount: 0,
  };
}
