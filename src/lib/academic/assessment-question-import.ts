/**
 * Client-safe Excel/CSV question import, Google Forms URL checks, and
 * objective scoring for academic assessments. Does not grade PDFs.
 */

import { parseCsv, toCsv } from "@/lib/imports/csv";
import {
  questionsReadyToSave,
  validateAcademicAssessmentQuestionPayload,
  type AcademicAssessmentQuestion,
} from "@/lib/academic/assessment-questions";

export const QUESTION_IMPORT_HEADERS = [
  "question_id",
  "question_type",
  "question_text",
  "option_a",
  "option_b",
  "option_c",
  "option_d",
  "correct_answer",
  "marks",
  "explanation",
] as const;

export const QUESTION_IMPORT_SAMPLE = [
  "Q1",
  "SINGLE_CHOICE",
  "What is 2 + 2?",
  "3",
  "4",
  "5",
  "6",
  "B",
  "1",
  "Four.",
];

const SUPPORTED_TYPES = new Set(["SINGLE_CHOICE", "MULTIPLE_CHOICE", "NUMBER", "SHORT_TEXT"]);

export type QuestionImportIssue = { row: number; message: string };

export type QuestionImportPreview = {
  questions: AcademicAssessmentQuestion[];
  issues: QuestionImportIssue[];
  duplicateIds: string[];
  totalMarks: number;
};

export function questionImportCsvTemplate(): string {
  return toCsv([...QUESTION_IMPORT_HEADERS], [[...QUESTION_IMPORT_SAMPLE]]);
}

export function recordsFromCsvText(text: string): Record<string, string>[] {
  return parseCsv(text);
}

function letterToOption(letter: string, options: string[]): string | null {
  const trimmed = letter.trim();
  const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
  if (map[trimmed.toUpperCase()] != null) {
    const option = options[map[trimmed.toUpperCase()]!];
    return option && option.length > 0 ? option : null;
  }
  return options.find((option) => option === trimmed) ?? null;
}

export function previewQuestionImport(records: Record<string, string>[]): QuestionImportPreview {
  const issues: QuestionImportIssue[] = [];
  const questions: AcademicAssessmentQuestion[] = [];
  const seen = new Map<string, number>();
  const duplicateIds: string[] = [];

  records.forEach((record, index) => {
    const row = index + 2;
    const questionId = (record.question_id ?? "").trim();
    const type = (record.question_type ?? "SINGLE_CHOICE").trim().toUpperCase();
    const prompt = (record.question_text ?? "").trim();
    if (!prompt) {
      issues.push({ row, message: "question_text is required." });
      return;
    }
    if (!SUPPORTED_TYPES.has(type)) {
      issues.push({
        row,
        message: `Unsupported question_type ${type}. Use SINGLE_CHOICE, MULTIPLE_CHOICE, NUMBER, or SHORT_TEXT.`,
      });
      return;
    }
    if (questionId) {
      const prior = seen.get(questionId);
      if (prior) {
        duplicateIds.push(questionId);
        issues.push({ row, message: `Duplicate question_id ${questionId} (also row ${prior}).` });
        return;
      }
      seen.set(questionId, row);
    }
    const options = [record.option_a, record.option_b, record.option_c, record.option_d]
      .map((value) => (value ?? "").trim())
      .filter(Boolean);
    const marks = Number(record.marks ?? "1");
    if (!Number.isFinite(marks) || marks <= 0) {
      issues.push({ row, message: "marks must be a positive number." });
      return;
    }
    let correct: string[] = [];
    if (type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE") {
      const parts = (record.correct_answer ?? "")
        .split(/[|,]/)
        .map((part) => part.trim())
        .filter(Boolean);
      correct = parts
        .map((part) => letterToOption(part, options))
        .filter((value): value is string => Boolean(value));
      if (correct.length !== parts.length || (type === "SINGLE_CHOICE" && correct.length !== 1)) {
        issues.push({
          row,
          message: "correct_answer must match option letters (A–D) or option text.",
        });
        return;
      }
    } else if (type === "NUMBER" || type === "SHORT_TEXT") {
      const answer = (record.correct_answer ?? "").trim();
      if (!answer) {
        issues.push({ row, message: "correct_answer is required for this question type." });
        return;
      }
      correct = [answer];
    }
    questions.push({
      question_type: type as AcademicAssessmentQuestion["question_type"],
      prompt,
      options: type === "NUMBER" || type === "SHORT_TEXT" ? [] : options,
      correct_answer: correct,
      marks,
      negative_marks: 0,
      explanation: (record.explanation ?? "").trim() || null,
      section_label: questionId || null,
      sort_order: questions.length,
    });
  });

  const validated = validateAcademicAssessmentQuestionPayload(questions);
  if (!validated.ok) {
    issues.push({ row: 0, message: validated.message });
    return { questions: [], issues, duplicateIds, totalMarks: 0 };
  }
  const totalMarks = validated.questions.reduce((sum, question) => sum + Number(question.marks ?? 0), 0);
  return { questions: validated.questions, issues, duplicateIds, totalMarks };
}

const GOOGLE_FORMS_HOSTS = new Set(["docs.google.com", "forms.gle"]);

export function validateGoogleFormsUrl(raw: string): { ok: true; url: string } | { ok: false; message: string } {
  const value = raw.trim();
  if (!value) return { ok: false, message: "Enter a Google Forms URL." };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, message: "Enter a valid URL." };
  }
  if (url.protocol !== "https:") {
    return { ok: false, message: "Google Forms links must use HTTPS." };
  }
  if (url.username || url.password) {
    return { ok: false, message: "Google Forms links cannot include credentials." };
  }
  const host = url.hostname.toLowerCase();
  const allowed =
    GOOGLE_FORMS_HOSTS.has(host) ||
    host.endsWith(".google.com") && url.pathname.includes("/forms/");
  if (!allowed) {
    return { ok: false, message: "Only Google Forms hosts are allowed (docs.google.com or forms.gle)." };
  }
  if (host === "docs.google.com" && !url.pathname.includes("/forms/")) {
    return { ok: false, message: "docs.google.com links must be a Forms path." };
  }
  return { ok: true, url: url.toString() };
}

export function scoreObjectiveAnswers(
  questions: AcademicAssessmentQuestion[],
  answers: Record<number, string>,
): { obtained: number; maximum: number; pendingManual: number } {
  let obtained = 0;
  let maximum = 0;
  let pendingManual = 0;
  questions.forEach((question, index) => {
    const marks = Number(question.marks ?? 0);
    maximum += marks;
    if (question.question_type === "SHORT_TEXT" && question.difficulty === "DESCRIPTIVE") {
      pendingManual += 1;
      return;
    }
    const expected = (question.correct_answer ?? []).map((value) => String(value).trim().toLowerCase());
    const given = (answers[index] ?? "").trim().toLowerCase();
    if (!given) return;
    if (question.question_type === "MULTIPLE_CHOICE") {
      const givenParts = given
        .split(/[|,]/)
        .map((part) => part.trim())
        .filter(Boolean)
        .sort();
      if (givenParts.join("|") === [...expected].sort().join("|")) obtained += marks;
      return;
    }
    if (expected.length === 1 && given === expected[0]) obtained += marks;
  });
  return { obtained, maximum, pendingManual };
}

export type CreateQuestionMethod = "upload" | "google" | "native";

export type CreateQuestionDraft = {
  method: CreateQuestionMethod;
  questions: AcademicAssessmentQuestion[];
  googleFormUrl: string;
  pdfFileName: string | null;
  importIssueCount: number;
};

export function questionMarksTotal(questions: AcademicAssessmentQuestion[]) {
  return questions.reduce((sum, question) => sum + Number(question.marks ?? 0), 0);
}

/** Blocks schedule of a questionless assessment. Draft keeps invalid rows on the form. */
export function validateCreateQuestionDraft(
  draft: CreateQuestionDraft,
  intent: "draft" | "schedule",
  maximumMarks: number,
): string | null {
  const ready = questionsReadyToSave(draft.questions);
  if (draft.method === "google") {
    if (!draft.googleFormUrl.trim()) {
      return intent === "schedule" ? "Enter a Google Forms link before scheduling." : null;
    }
    const checked = validateGoogleFormsUrl(draft.googleFormUrl);
    return checked.ok ? null : checked.message;
  }
  if (draft.method === "upload") {
    if (draft.importIssueCount > 0) {
      return "Fix the question file errors before saving. Nothing was imported.";
    }
    if (draft.pdfFileName && ready.length === 0) {
      return null;
    }
    if (ready.length === 0) {
      return intent === "schedule"
        ? "Import a valid question file or attach a PDF paper before scheduling."
        : null;
    }
  }
  if (draft.method === "native") {
    if (ready.length === 0) {
      return intent === "schedule" ? "Add at least one question before scheduling." : null;
    }
  }
  if (ready.length > 0) {
    const validated = validateAcademicAssessmentQuestionPayload(ready);
    if (!validated.ok) return validated.message;
    const total = questionMarksTotal(validated.questions);
    if (Number.isFinite(maximumMarks) && Math.abs(total - maximumMarks) > 0.01) {
      return `Question marks total ${total}. Assessment maximum is ${maximumMarks}. Reconcile them before saving.`;
    }
  }
  return null;
}
