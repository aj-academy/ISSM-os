/**
 * Client-safe academic assessment question bank types and validators.
 * Reuses Admissions Assessment Center question kinds for the native builder.
 */

export type AcademicAssessmentQuestionType =
  | "SINGLE_CHOICE"
  | "MULTIPLE_CHOICE"
  | "NUMBER"
  | "SHORT_TEXT";

export type AcademicAssessmentQuestion = {
  id?: string;
  question_type: AcademicAssessmentQuestionType;
  prompt: string;
  options?: unknown[];
  correct_answer?: unknown[];
  marks?: number;
  negative_marks?: number;
  explanation?: string | null;
  section_label?: string | null;
  difficulty?: string | null;
  sort_order?: number;
};

/**
 * Rows the question editor is ready to store.
 * A trailing blank row from "Add question" is omitted so it cannot reject the
 * questions that already have prompts. An editor with only blank rows is not a
 * request to wipe the bank; the caller must keep that as a validation error.
 * An empty list means every question was removed.
 */
export function questionsReadyToSave(
  questions: AcademicAssessmentQuestion[],
): AcademicAssessmentQuestion[] {
  return questions
    .filter((question) => question.prompt.trim().length > 0)
    .map((question, index) => ({
      ...question,
      prompt: question.prompt.trim(),
      sort_order: index,
    }));
}

function sortAnswerKeyByOptions(options: unknown[], key: unknown[]): unknown[] {
  return [...key].sort(
    (a, b) =>
      options.findIndex((o) => String(o) === String(a)) -
      options.findIndex((o) => String(o) === String(b)),
  );
}

/**
 * Validates and normalises a question payload for persistence.
 * Returns field-level message on failure.
 */
export function validateAcademicAssessmentQuestionPayload(
  questions: AcademicAssessmentQuestion[],
): { ok: true; questions: AcademicAssessmentQuestion[] } | { ok: false; message: string } {
  for (const q of questions) {
    if (!q.prompt.trim()) {
      return { ok: false, message: "Each question needs a prompt." };
    }
  }

  const normalised: AcademicAssessmentQuestion[] = [];
  for (const q of questions) {
    const options = q.options ?? [];
    const key = q.correct_answer ?? [];
    if (q.question_type === "SINGLE_CHOICE") {
      if (options.length < 2) {
        return { ok: false, message: "Single-choice questions need at least two options." };
      }
      if (key.length !== 1 || !options.some((o) => String(o) === String(key[0]))) {
        return {
          ok: false,
          message: "Single-choice questions need exactly one correct answer that matches an option.",
        };
      }
      normalised.push({ ...q, prompt: q.prompt.trim() });
      continue;
    }
    if (q.question_type === "MULTIPLE_CHOICE") {
      if (options.length < 2) {
        return { ok: false, message: "Multiple-choice questions need at least two options." };
      }
      if (key.length < 1 || !key.every((k) => options.some((o) => String(o) === String(k)))) {
        return {
          ok: false,
          message: "Multiple-choice correct answers must each match an option.",
        };
      }
      normalised.push({
        ...q,
        prompt: q.prompt.trim(),
        correct_answer: sortAnswerKeyByOptions(options, Array.from(new Set(key.map(String)))),
      });
      continue;
    }
    if (q.difficulty === "SHORT_ANSWER") {
      if ((q.correct_answer ?? []).length !== 1 || !String(q.correct_answer?.[0] ?? "").trim()) {
        return { ok: false, message: "Short-answer questions need one exact correct answer." };
      }
      normalised.push({ ...q, prompt: q.prompt.trim() });
      continue;
    }
    if (q.difficulty === "DESCRIPTIVE") {
      normalised.push({
        ...q,
        prompt: q.prompt.trim(),
        correct_answer: [],
        question_type: "SHORT_TEXT",
      });
      continue;
    }
    if (q.question_type === "NUMBER") {
      if (key.length !== 1 || !Number.isFinite(Number(key[0])) || String(key[0]).trim() === "") {
        return { ok: false, message: "Number questions need exactly one numeric correct answer." };
      }
      normalised.push({ ...q, prompt: q.prompt.trim() });
      continue;
    }
    normalised.push({ ...q, prompt: q.prompt.trim() });
  }

  return { ok: true, questions: normalised };
}
