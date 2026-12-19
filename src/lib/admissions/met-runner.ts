/**
 * Client-safe MET runner types and pure helpers (no server-only imports).
 *
 * SECURITY: nothing exported here may carry `correct_answer` or `explanation`
 * to the student. `canonicalizeMetAnswer` accepts the stored question row so it
 * can only be executed server-side; its output is the *student's* answer.
 */

export type MetAttemptStatus =
  | "SCHEDULED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "EXPIRED"
  | "CANCELLED"
  | "PENDING_REVIEW";

export const MET_ATTEMPT_STATUS_LABELS: Record<MetAttemptStatus, string> = {
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
  PENDING_REVIEW: "Pending review",
};

export const MET_SHORT_TEXT_WARNING =
  "SHORT_TEXT questions cannot be auto-scored: any attempt containing one is held as PENDING_REVIEW and receives no score until a reviewer scores it. Prefer SINGLE_CHOICE, MULTIPLE_CHOICE or NUMBER for production tests.";

export const MET_ANSWER_MAX_ITEMS = 50;
export const MET_ANSWER_MAX_LENGTH = 2000;

/** Question as delivered to a student (no answer key, no explanation). */
export type MetRunnerQuestion = {
  id: string;
  question_type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "NUMBER" | "SHORT_TEXT";
  prompt: string;
  options: string[];
  marks: number;
  section_label: string | null;
};

export type MetRunnerSession = {
  attemptId: string;
  title: string;
  description: string | null;
  durationMinutes: number;
  startedAt: string | null;
  /** Authoritative server deadline (ISO). */
  deadlineAt: string;
  /** Server clock at response time, for client skew correction. */
  serverNow: string;
  totalMarks: number;
  deliveryMode: "NATIVE" | "HTML";
  htmlDocument: string | null;
  cameraRequired: boolean;
  /** Native camera assessments only. Minutes between still captures after start. */
  snapshotIntervalMinutes: 1 | 2 | 3 | 5;
  monitorTabSwitch: boolean;
  monitorFullscreen: boolean;
  questions: MetRunnerQuestion[];
  /** Previously autosaved answers, keyed by question id. */
  answers: Record<string, string[]>;
  /** Server-persisted confirmed tab-switch / focus-loss incident count (survives refresh/reconnect). */
  tabSwitchIncidentCount?: number;
};

export type MetResultSummary = {
  title: string;
  status: "SUBMITTED" | "PENDING_REVIEW";
  /** Always null for applicants. Official marks stay on the staff record. */
  score: null;
  maxScore: null;
  percentage: null;
  result: null;
  submittedAt: string | null;
  autoSubmitted: boolean;
};

/** Applicant-facing result. Scores, pass/fail, and evaluator remarks are removed. */
export function redactApplicantAssessmentResult(input: {
  title: string;
  status: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  score?: number | null;
  maxScore?: number | null;
  percentage?: number | null;
  result?: string | null;
  evaluatorRemarks?: string | null;
  clientReportedScore?: number | null;
}): MetResultSummary {
  return {
    title: input.title,
    status: input.status === "PENDING_REVIEW" ? "PENDING_REVIEW" : "SUBMITTED",
    score: null,
    maxScore: null,
    percentage: null,
    result: null,
    submittedAt: input.submittedAt,
    autoSubmitted: Boolean(input.autoSubmitted),
  };
}

export type MetUnavailableReason = "NOT_YET" | "EXPIRED" | "CANCELLED";

export type MetPublicView = {
  title: string;
  description: string | null;
  durationMinutes: number;
  questionCount: number;
  totalMarks: number;
  deliveryMode: "NATIVE" | "HTML";
  instructions: string | null;
  cameraRequired: boolean;
  snapshotIntervalMinutes: 1 | 2 | 3 | 5;
  monitorTabSwitch: boolean;
  monitorFullscreen: boolean;
  availableFrom: string | null;
  availableUntil: string | null;
  serverNow: string;
} & (
  | { state: "READY" }
  | { state: "IN_PROGRESS"; deadlineAt: string }
  | { state: "COMPLETED"; summary: MetResultSummary }
  | { state: "UNAVAILABLE"; reason: MetUnavailableReason; message: string }
);

export type MetResolveResult =
  | { state: "IN_PROGRESS"; session: MetRunnerSession }
  | { state: "COMPLETED"; summary: MetResultSummary }
  | { state: "UNAVAILABLE"; reason: MetUnavailableReason; message: string };

export type MetAttemptStaffRow = {
  id: string;
  met_test_id: string;
  test_code: string | null;
  test_title: string | null;
  attempt_number: number;
  status: MetAttemptStatus;
  token_expires_at: string;
  available_from: string | null;
  available_until: string | null;
  started_at: string | null;
  deadline_at: string | null;
  submitted_at: string | null;
  score: number | null;
  max_score: number | null;
  percentage: number | null;
  result: "PASS" | "FAIL" | null;
  score_verification: "SERVER" | "PENDING_REVIEW" | "UNVERIFIED" | null;
  client_reported_score: number | null;
  monitoring_events: number;
  auto_submitted: boolean;
  created_at: string;
  /** Configured test pass mark, used to re-check a stored result. */
  pass_mark: number | null;
  application_id?: string | null;
  client_reported_max?: number | null;
  evaluation_status?: "NONE" | "DRAFT" | "FINAL" | null;
  evaluator_remarks?: string | null;
  draft_score?: number | null;
  draft_max_score?: number | null;
};

export type MetAttemptStaffAnswer = {
  question_id: string;
  prompt: string;
  question_type: string;
  marks: number;
  answer: unknown[];
  correct_answer: unknown[];
  marks_awarded: number | null;
  is_correct: boolean | null;
  difficulty?: string | null;
  is_required?: boolean;
  proposed_marks?: number | null;
  evaluator_note?: string | null;
};

export type MetAttemptStaffDetail = MetAttemptStaffRow & {
  delivery_mode: "NATIVE" | "HTML";
  submission_preview: string | null;
  answers: MetAttemptStaffAnswer[];
};

export type MetPublishedTestOption = {
  id: string;
  code: string;
  title: string;
  duration_minutes: number;
  pass_mark: number;
  attempts_allowed: number;
  available_from: string | null;
  available_until: string | null;
  question_count: number;
  has_short_text: boolean;
  /** Native question bank vs HTML embedded exam. */
  delivery_mode: "NATIVE" | "HTML";
};

/** Staff-facing option label — avoids misleading "0 Q" for HTML exams. */
export function formatMetPublishedTestLabel(test: MetPublishedTestOption) {
  const questions =
    test.delivery_mode === "HTML"
      ? "HTML exam"
      : `${test.question_count} Q`;
  const review = test.has_short_text ? " · ⚠ manual review" : "";
  return `${test.title} (${test.code}) · ${test.duration_minutes} min · ${questions}${review}`;
}

export function metAttemptIsActive(status: MetAttemptStatus) {
  return status === "SCHEDULED" || status === "IN_PROGRESS";
}

/** Latest non-cancelled attempt (by attempt_number, then created_at). */
export function pickLatestMetAttempt<T extends { status: string; attempt_number: number; created_at: string }>(
  attempts: T[],
): T | null {
  return (
    [...attempts]
      .filter((row) => row.status !== "CANCELLED")
      .sort((left, right) => {
        if (right.attempt_number !== left.attempt_number) {
          return right.attempt_number - left.attempt_number;
        }
        return right.created_at.localeCompare(left.created_at);
      })[0] ?? null
  );
}

/**
 * Best official scored attempt (highest percentage, then score).
 * Never invents scores from incomplete or unverified submissions.
 */
export function pickBestOfficialMetAttempt(
  attempts: MetAttemptStaffRow[],
): MetAttemptStaffRow | null {
  const scored = attempts.filter(
    (attempt) =>
      attempt.status === "SUBMITTED" &&
      attempt.score_verification === "SERVER" &&
      attempt.score != null &&
      Number.isFinite(attempt.score) &&
      attempt.result != null,
  );
  if (scored.length === 0) return null;
  return [...scored].sort((left, right) => {
    const pctL = left.percentage ?? -1;
    const pctR = right.percentage ?? -1;
    if (pctR !== pctL) return pctR - pctL;
    const scoreL = left.score ?? -1;
    const scoreR = right.score ?? -1;
    if (scoreR !== scoreL) return scoreR - scoreL;
    return right.attempt_number - left.attempt_number;
  })[0];
}

export type MetSendEmailStatus =
  | "QUEUED"
  | "NOT_REQUESTED"
  | "NO_TEMPLATE"
  | "FAILED";

export type MetCreateAttemptResult = {
  attemptId: string;
  attemptNumber: number;
  /** Raw-token URL: returned exactly once, never persisted. */
  metUrl: string;
  tokenExpiresAt: string;
  availableFrom: string | null;
  availableUntil: string | null;
  email: { status: MetSendEmailStatus; message: string };
};

/** Seconds remaining until `deadlineAt`, using a server-corrected clock. */
export function metSecondsRemaining(deadlineAt: string, clockOffsetMs: number, nowMs = Date.now()) {
  const deadline = new Date(deadlineAt).getTime();
  if (Number.isNaN(deadline)) return 0;
  return Math.max(0, Math.ceil((deadline - (nowMs + clockOffsetMs)) / 1000));
}

export function formatMetCountdown(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

type CanonicalQuestion = {
  question_type: string;
  options: unknown;
  correct_answer: unknown;
};

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toRawItems(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string" || typeof raw === "number"
      ? [raw]
      : [];
  if (list.length > MET_ANSWER_MAX_ITEMS) {
    throw new RangeError("Too many answer values.");
  }
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string" && typeof item !== "number") {
      throw new TypeError("Invalid answer value.");
    }
    const text = String(item).trim();
    if (text.length > MET_ANSWER_MAX_LENGTH) {
      throw new RangeError("Answer is too long.");
    }
    if (text.length > 0) out.push(text);
  }
  return out;
}

/**
 * Normalise a student's raw answer into the exact jsonb shape the grading RPC
 * compares with `=` against `correct_answer` (order- and type-sensitive).
 * Returns `[]` for "unanswered". Throws TypeError/RangeError for malformed input.
 *
 * The output never reveals whether the answer is correct: matching values are
 * substituted by the stored representation only so equal answers compare equal.
 */
export function canonicalizeMetAnswer(question: CanonicalQuestion, raw: unknown): unknown[] {
  const items = toRawItems(raw);
  if (items.length === 0) return [];

  const options = asArray(question.options);
  const correct = asArray(question.correct_answer);

  switch (question.question_type) {
    case "SHORT_TEXT":
      return [items.join(" ").slice(0, MET_ANSWER_MAX_LENGTH)];

    case "NUMBER": {
      if (items.length !== 1) throw new TypeError("Enter a single number.");
      const value = Number(items[0]);
      if (!Number.isFinite(value)) throw new TypeError("Enter a valid number.");
      const match = correct.find((c) => Number(c) === value && String(c).trim() !== "");
      return [match !== undefined ? match : items[0]];
    }

    case "SINGLE_CHOICE": {
      if (items.length !== 1) throw new TypeError("Select a single option.");
      const optionIndex = options.findIndex((o) => String(o) === items[0]);
      if (optionIndex < 0) throw new TypeError("Selected option is not valid.");
      const match = correct.find((c) => String(c) === items[0]);
      return [match !== undefined ? match : options[optionIndex]];
    }

    case "MULTIPLE_CHOICE": {
      const unique = Array.from(new Set(items));
      for (const item of unique) {
        if (!options.some((o) => String(o) === item)) {
          throw new TypeError("Selected option is not valid.");
        }
      }
      const correctKeys = correct.map(String);
      const sameSet =
        correctKeys.length === unique.length &&
        correctKeys.every((key) => unique.includes(key)) &&
        new Set(correctKeys).size === correctKeys.length;
      if (sameSet) return [...correct];
      return unique
        .map((item) => options.find((o) => String(o) === item) as unknown)
        .sort(
          (a, b) =>
            options.findIndex((o) => String(o) === String(a)) -
            options.findIndex((o) => String(o) === String(b)),
        );
    }

    default:
      throw new TypeError("Unsupported question type.");
  }
}

/** Order MULTIPLE_CHOICE keys by option order (used when saving the answer key). */
export function sortMetAnswerKeyByOptions(options: unknown[], key: unknown[]): unknown[] {
  return [...key].sort(
    (a, b) =>
      options.findIndex((o) => String(o) === String(a)) -
      options.findIndex((o) => String(o) === String(b)),
  );
}

/** Deterministic Fisher–Yates shuffle (stable per seed, e.g. attempt id). */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let state = h >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
