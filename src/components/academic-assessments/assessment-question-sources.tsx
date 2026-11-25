"use client";

import { useMemo, useState } from "react";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import {
  QUESTION_IMPORT_HEADERS,
  previewQuestionImport,
  questionImportCsvTemplate,
  recordsFromCsvText,
  validateGoogleFormsUrl,
  type QuestionImportPreview,
} from "@/lib/academic/assessment-question-import";
import type { AcademicAssessmentQuestion } from "@/lib/academic/assessment-questions";
import { saveAcademicAssessmentDeliveryAction } from "@/server/actions/academic-assessment-questions";

type Source = "upload" | "google" | "native";

const MAX_SPREADSHEET_BYTES = 2 * 1024 * 1024;
const MAX_PDF_BYTES = 8 * 1024 * 1024;

export function AssessmentQuestionSources({
  assessmentId,
  canManage,
  onImport,
}: {
  assessmentId: string;
  canManage: boolean;
  onImport: (questions: AcademicAssessmentQuestion[]) => void;
}) {
  const { confirm } = useIssmConfirm();
  const { ask, report } = useGuardedMutation();
  const [source, setSource] = useState<Source>("native");
  const [preview, setPreview] = useState<QuestionImportPreview | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formsUrl, setFormsUrl] = useState("");
  const [formsMessage, setFormsMessage] = useState<string | null>(null);
  const [pdfName, setPdfName] = useState<string | null>(null);

  const formsCheck = useMemo(() => (formsUrl.trim() ? validateGoogleFormsUrl(formsUrl) : null), [formsUrl]);

  async function warnSourceChange(next: Source) {
    if (next === source) return;
    if (preview?.questions.length || formsUrl || pdfName) {
      const ok = await confirm({
        action: "CUSTOM",
        title: "Change question source?",
        message: "Changing the question source clears the unsaved import on this step. Continue?",
        confirmLabel: "Continue",
        destructive: true,
      });
      if (!ok) return;
    }
    setSource(next);
    setPreview(null);
    setFileError(null);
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
    sheet.addRow([
      "Q1",
      "SINGLE_CHOICE",
      "What is 2 + 2?",
      "3",
      "4",
      "5",
      "6",
      "B",
      1,
      "Four.",
    ]);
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

  async function onFile(file: File | undefined) {
    setFileError(null);
    setPreview(null);
    if (!file) return;
    const name = file.name.toLowerCase();
    if (file.size > MAX_SPREADSHEET_BYTES) {
      setFileError("Spreadsheet must be 2 MB or smaller.");
      return;
    }
    if (name.endsWith(".csv")) {
      const text = await file.text();
      setPreview(previewQuestionImport(recordsFromCsvText(text)));
      return;
    }
    if (name.endsWith(".xlsx")) {
      const ExcelJS = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const sheet = workbook.worksheets[0];
      if (!sheet) {
        setFileError("The workbook has no worksheet.");
        return;
      }
      const headerRow = sheet.getRow(1);
      const headers = QUESTION_IMPORT_HEADERS.map((_, index) =>
        String(headerRow.getCell(index + 1).text ?? "")
          .trim()
          .toLowerCase(),
      );
      const records: Record<string, string>[] = [];
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const record: Record<string, string> = {};
        headers.forEach((header, index) => {
          if (!header) return;
          const cell = row.getCell(index + 1);
          record[header] = String(cell.text ?? cell.value ?? "").trim();
        });
        if (Object.values(record).some((value) => value.length > 0)) records.push(record);
      });
      setPreview(previewQuestionImport(records));
      return;
    }
    if (name.endsWith(".pdf")) {
      if (file.size > MAX_PDF_BYTES) {
        setFileError("PDF must be 8 MB or smaller.");
        return;
      }
      setPdfName(file.name);
      const saved = await saveAcademicAssessmentDeliveryAction({
        assessmentId,
        pdfFileName: file.name,
      });
      setFileError(
        saved.ok
          ? saved.message
          : saved.message,
      );
      return;
    }
    setFileError("Upload a .csv, .xlsx, or .pdf file.");
  }

  return (
    <div className="space-y-3 rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] p-3" data-question-sources="true">
      <p className="text-[13px] font-semibold text-[var(--issm-ink)]">Question setup</p>
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Question source">
        {(
          [
            ["upload", "Upload question file"],
            ["google", "Google Forms link"],
            ["native", "Create questions in ISSM"],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            type="button"
            size="compact"
            variant={source === id ? "default" : "outline"}
            aria-pressed={source === id}
            disabled={!canManage}
            onClick={() => warnSourceChange(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      {source === "upload" ? (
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
            Question file (.xlsx, .csv, or PDF paper)
            <input
              type="file"
              accept=".xlsx,.csv,.pdf,application/pdf,text/csv"
              className="mt-1 block w-full text-[13px]"
              disabled={!canManage}
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </label>
          {fileError ? (
            <p className="text-[13px] text-[var(--issm-ink)]" role="status">
              {fileError}
            </p>
          ) : null}
          {pdfName ? (
            <p className="text-[13px]">Paper attached for preview: {pdfName}</p>
          ) : null}
          {preview ? (
            <div className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3">
              <p className="text-[13px]">
                {preview.questions.length} valid questions · {preview.totalMarks} marks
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
                disabled={!canManage || preview.questions.length === 0 || preview.issues.length > 0}
                onClick={() => onImport(preview.questions)}
              >
                Confirm import
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {source === "google" ? (
        <div className="space-y-2">
          <label className="block text-[12px] text-[var(--issm-muted)]">
            Google Forms URL
            <input
              type="url"
              value={formsUrl}
              disabled={!canManage}
              onChange={(event) => {
                setFormsUrl(event.target.value);
                setFormsMessage(null);
              }}
              placeholder="https://docs.google.com/forms/..."
              className="mt-1 flex h-10 w-full rounded-md border border-input bg-white px-3 text-sm"
            />
          </label>
          {formsCheck && !formsCheck.ok ? (
            <p className="text-[13px] text-destructive" role="alert">
              {formsCheck.message}
            </p>
          ) : null}
          <Button
            type="button"
            size="compact"
            disabled={!canManage || !formsCheck?.ok}
            onClick={() => {
              if (!formsCheck?.ok) return;
              const formsUrlToSave = formsCheck.url;
              void (async () => {
                const accepted = await ask("SAVE", {
                  title: "Save this Google Form link?",
                  message: "Are you sure you want to save these changes?",
                  confirmLabel: "Save",
                });
                if (!accepted) return;
                const saved = await saveAcademicAssessmentDeliveryAction({
                  assessmentId,
                  googleFormUrl: formsUrlToSave,
                });
                setFormsMessage(saved.message);
                report(saved);
              })();
            }}
          >
            Save Google Form link
          </Button>
          {formsMessage ? <p className="text-[13px]">{formsMessage}</p> : null}
          <p className="text-[12px] text-[var(--issm-muted)]">
            Students see Open Google Form. Marks come from an authorized response export, not from the click.
          </p>
        </div>
      ) : null}

      {source === "native" ? (
        <p className="text-[13px] text-[var(--issm-muted)]">
          Use the question bank below. Imported Excel/CSV rows land here and stay editable. Objective
          questions score from the answer key. Descriptive answers stay for faculty marking. PDF papers
          are not auto-graded.
        </p>
      ) : null}
    </div>
  );
}
