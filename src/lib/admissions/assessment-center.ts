/**
 * Assessment Center view models. These reuse MET tests and attempts;
 * they do not define a second assessment store.
 */

export const ASSESSMENT_QUESTION_KINDS = [
  "MCQ_SINGLE",
  "MCQ_MULTIPLE",
  "TRUE_FALSE",
  "SHORT_ANSWER",
  "DESCRIPTIVE",
  "NUMERICAL",
  "LOGICAL",
] as const;

export type AssessmentQuestionKind = (typeof ASSESSMENT_QUESTION_KINDS)[number];

export const ASSESSMENT_QUESTION_KIND_LABELS: Record<AssessmentQuestionKind, string> = {
  MCQ_SINGLE: "MCQ — one correct answer",
  MCQ_MULTIPLE: "MCQ — multiple correct answers",
  TRUE_FALSE: "True / False",
  SHORT_ANSWER: "Short answer",
  DESCRIPTIVE: "Descriptive answer",
  NUMERICAL: "Numerical answer",
  LOGICAL: "Logical reasoning",
};

export type AssessmentDeliveryMode = "NATIVE" | "HTML";

type QuestionShape = {
  question_type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "NUMBER" | "SHORT_TEXT";
  difficulty?: string | null;
  options?: unknown[];
  correct_answer?: unknown[];
  prompt?: string;
  marks?: number;
  negative_marks?: number;
  explanation?: string | null;
  section_label?: string | null;
  sort_order?: number;
  id?: string;
};

export function questionKindOf(question: {
  question_type: string;
  difficulty?: string | null;
}): AssessmentQuestionKind {
  if (question.difficulty === "TRUE_FALSE") return "TRUE_FALSE";
  if (question.difficulty === "SHORT_ANSWER") return "SHORT_ANSWER";
  if (question.difficulty === "DESCRIPTIVE") return "DESCRIPTIVE";
  if (question.difficulty === "LOGICAL") return "LOGICAL";
  if (question.question_type === "MULTIPLE_CHOICE") return "MCQ_MULTIPLE";
  if (question.question_type === "NUMBER") return "NUMERICAL";
  if (question.question_type === "SHORT_TEXT") return "DESCRIPTIVE";
  return "MCQ_SINGLE";
}

export function applyQuestionKind<T extends QuestionShape>(question: T, kind: AssessmentQuestionKind): T {
  if (kind === "TRUE_FALSE") {
    const correct = (question.correct_answer ?? []).map(String).filter((value) => value === "True" || value === "False");
    return {
      ...question,
      question_type: "SINGLE_CHOICE",
      difficulty: "TRUE_FALSE",
      options: ["True", "False"],
      correct_answer: correct.length === 1 ? correct : ["True"],
    };
  }
  if (kind === "SHORT_ANSWER") {
    return { ...question, question_type: "SHORT_TEXT", difficulty: "SHORT_ANSWER", options: [] };
  }
  if (kind === "DESCRIPTIVE") {
    return {
      ...question,
      question_type: "SHORT_TEXT",
      difficulty: "DESCRIPTIVE",
      options: [],
      correct_answer: [],
    };
  }
  if (kind === "NUMERICAL") {
    return { ...question, question_type: "NUMBER", difficulty: null, options: [] };
  }
  if (kind === "LOGICAL") {
    return { ...question, question_type: "SINGLE_CHOICE", difficulty: "LOGICAL" };
  }
  if (kind === "MCQ_MULTIPLE") {
    return { ...question, question_type: "MULTIPLE_CHOICE", difficulty: null };
  }
  return { ...question, question_type: "SINGLE_CHOICE", difficulty: null };
}

export type AssessmentAttemptSnapshot = {
  id: string;
  met_test_id: string;
  application_id: string;
  status: string;
  result: "PASS" | "FAIL" | null;
  score_verification: "SERVER" | "PENDING_REVIEW" | "UNVERIFIED" | null;
};

/** Staff-facing attempt row for Assessment Center Assigned / Results tabs. */
export type AssessmentCenterAttemptRow = AssessmentAttemptSnapshot & {
  applicant_name: string;
  application_number: string;
  programme_name: string;
  test_title: string;
  test_code: string;
  score: number | null;
  max_score: number | null;
};

export type AssessmentTestSnapshot = {
  id: string;
  code: string;
  title: string;
  status: "DRAFT" | "PUBLISHED" | "INACTIVE" | "ARCHIVED";
  duration_minutes: number;
  pass_mark: number;
  delivery_mode: AssessmentDeliveryMode;
  max_marks: number;
};

export type AssessmentCenterStats = {
  total: number;
  active: number;
  assigned: number;
  completed: number;
  pendingAttempts: number;
  pendingEvaluations: number;
  passed: number;
  failed: number;
};

const COMPLETED = new Set(["SUBMITTED", "PENDING_REVIEW"]);
const OPEN = new Set(["SCHEDULED", "IN_PROGRESS"]);

export function isOfficialPass(attempt: AssessmentAttemptSnapshot) {
  return (
    attempt.status === "SUBMITTED" &&
    attempt.result === "PASS" &&
    attempt.score_verification !== "UNVERIFIED" &&
    attempt.score_verification !== "PENDING_REVIEW"
  );
}

export function summarizeAssessmentCenter(
  tests: AssessmentTestSnapshot[],
  attempts: AssessmentAttemptSnapshot[],
): AssessmentCenterStats {
  const visible = tests.filter((test) => test.status !== "ARCHIVED");
  return {
    total: visible.length,
    active: visible.filter((test) => test.status === "PUBLISHED").length,
    assigned: new Set(
      attempts.filter((attempt) => attempt.status !== "CANCELLED").map((attempt) => attempt.application_id),
    ).size,
    completed: attempts.filter((attempt) => COMPLETED.has(attempt.status)).length,
    pendingAttempts: attempts.filter((attempt) => OPEN.has(attempt.status)).length,
    pendingEvaluations: attempts.filter(
      (attempt) =>
        attempt.status === "PENDING_REVIEW" ||
        attempt.score_verification === "UNVERIFIED" ||
        attempt.score_verification === "PENDING_REVIEW",
    ).length,
    passed: attempts.filter(isOfficialPass).length,
    failed: attempts.filter(
      (attempt) =>
        attempt.status === "SUBMITTED" &&
        attempt.result === "FAIL" &&
        attempt.score_verification !== "UNVERIFIED",
    ).length,
  };
}

export function countsForTest(testId: string, attempts: AssessmentAttemptSnapshot[]) {
  const rows = attempts.filter((attempt) => attempt.met_test_id === testId && attempt.status !== "CANCELLED");
  return {
    assigned: new Set(rows.map((attempt) => attempt.application_id)).size,
    completed: rows.filter((attempt) => COMPLETED.has(attempt.status)).length,
  };
}

export const CANDIDATE_STATUS_LABELS = {
  SCHEDULED: "Not Started",
  IN_PROGRESS: "In Progress",
  SUBMITTED: "Submitted Successfully",
  PENDING_REVIEW: "Under Review",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
} as const;

/** Applicant-facing result. Scores and pass/fail are never included. */
export function candidateAssessmentStatus(status: string) {
  if (status in CANDIDATE_STATUS_LABELS) {
    return CANDIDATE_STATUS_LABELS[status as keyof typeof CANDIDATE_STATUS_LABELS];
  }
  return "Under Review";
}

export function assignedAttemptRows(attempts: AssessmentCenterAttemptRow[]) {
  return attempts.filter((attempt) => attempt.status !== "CANCELLED");
}

export function resultAttemptRows(attempts: AssessmentCenterAttemptRow[]) {
  return attempts.filter((attempt) => COMPLETED.has(attempt.status));
}

export function formatAttemptMarks(attempt: Pick<AssessmentCenterAttemptRow, "score" | "max_score" | "status" | "score_verification">) {
  if (attempt.status === "PENDING_REVIEW" || attempt.score_verification === "PENDING_REVIEW") {
    return "Pending review";
  }
  if (attempt.score == null) return "—";
  if (attempt.max_score == null) return String(attempt.score);
  return `${attempt.score} / ${attempt.max_score}`;
}
