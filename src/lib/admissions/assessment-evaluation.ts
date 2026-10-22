/**
 * Official assessment marks are entered by an evaluator.
 * A score reported by a custom HTML page is never copied into the official result.
 */

export type EvaluationAction = "DRAFT" | "FINALIZE" | "CORRECT";

export type EvaluationMarkItem = {
  questionId: string;
  marks: number;
  note: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isManualReviewQuestion(question: {
  question_type: string;
  difficulty?: string | null;
}) {
  return question.question_type === "SHORT_TEXT" && question.difficulty !== "SHORT_ANSWER";
}

export function officialPercentage(score: number, max: number) {
  if (!Number.isFinite(score) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.round((score / max) * 10000) / 100;
}

export function officialResult(percentage: number, passMark: number): "PASS" | "FAIL" {
  return percentage >= passMark ? "PASS" : "FAIL";
}

export function assertHtmlOfficialMarks(input: {
  officialScore: number | null;
  officialMax: number | null;
  clientReportedScore?: number | null;
}) {
  void input.clientReportedScore;
  if (input.officialScore == null || input.officialMax == null) {
    return "Enter the official marks and maximum. The score sent by the HTML page is not official.";
  }
  if (
    input.officialMax <= 0 ||
    input.officialScore < 0 ||
    input.officialScore > input.officialMax
  ) {
    return "Official marks must be between 0 and the maximum.";
  }
  return null;
}

export function assertCorrectionReason(reason: string) {
  const trimmed = reason.trim();
  if (trimmed.length < 10 || trimmed.length > 1000) {
    return "A correction needs a reason between 10 and 1000 characters.";
  }
  return null;
}

export function sumNativeMarks(
  questions: { marks: number; awarded: number | null; manual: boolean; required: boolean }[],
) {
  let missing = false;
  let score = 0;
  let max = 0;
  for (const question of questions) {
    max += question.marks;
    if (question.awarded == null) {
      if (question.manual && question.required) missing = true;
      continue;
    }
    score += question.awarded;
  }
  return {
    score: Math.round(score * 100) / 100,
    max: Math.round(max * 100) / 100,
    missing,
  };
}

export function htmlSubmissionPreview(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const answers = (payload as { answers?: unknown }).answers ?? null;
  try {
    const text = JSON.stringify(answers, null, 2);
    if (!text) return null;
    return text.length > 4000 ? `${text.slice(0, 4000)}…` : text;
  } catch {
    return null;
  }
}

export function isCounselorOfficialScore(attempt: {
  status: string;
  score_verification: string | null;
  result: "PASS" | "FAIL" | null;
}) {
  return (
    attempt.status === "SUBMITTED" &&
    (attempt.score_verification === "SERVER" || attempt.score_verification == null) &&
    (attempt.result === "PASS" || attempt.result === "FAIL")
  );
}

export function staffEvaluationLabel(status: string | null | undefined) {
  if (status === "FINAL") return "Finalized";
  if (status === "DRAFT") return "Draft saved";
  return "Not finalized";
}

export function parseEvaluationMarks(entries: Iterable<[string, string]>) {
  const notes = new Map<string, string>();
  const marks = new Map<string, string>();
  for (const [key, value] of entries) {
    if (key.startsWith("note:")) notes.set(key.slice(5), value);
    if (key.startsWith("marks:")) marks.set(key.slice(6), value);
  }
  const items: EvaluationMarkItem[] = [];
  for (const [questionId, raw] of marks) {
    if (!UUID_RE.test(questionId)) {
      return { ok: false as const, message: "A mark refers to an unknown question." };
    }
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const number = Number(trimmed);
    if (!Number.isFinite(number) || number < 0 || number > 1_000_000) {
      return { ok: false as const, message: "Marks must be a non-negative number." };
    }
    const note = (notes.get(questionId) ?? "").trim().slice(0, 2000);
    items.push({
      questionId,
      marks: Math.round(number * 100) / 100,
      note: note || null,
    });
  }
  return { ok: true as const, items };
}

export function parseOfficialNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const number = Number(trimmed);
  if (!Number.isFinite(number)) return Number.NaN;
  return Math.round(number * 100) / 100;
}
