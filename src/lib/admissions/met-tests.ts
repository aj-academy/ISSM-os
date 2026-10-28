/** Client-safe MET builder constants/types (no server-only imports). */

/**
 * Student-facing MET runner is live: token page `/met/[token]`, server-side
 * start/autosave/submit RPCs, and "Send MET" on the application Assessment tab.
 */
export const MET_RUNNER_READY = true;

export type AdmissionMetTestStatus = "DRAFT" | "PUBLISHED" | "INACTIVE" | "ARCHIVED";

export const ADMISSION_MET_TEST_STATUS_LABELS: Record<AdmissionMetTestStatus, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Active",
  INACTIVE: "Inactive",
  ARCHIVED: "Archived",
};

export type AdmissionMetQuestionType = "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "NUMBER" | "SHORT_TEXT";

export type AdmissionMetDeliveryMode = "NATIVE" | "HTML";

export type AdmissionMetQuestion = {
  id?: string;
  question_type: AdmissionMetQuestionType;
  prompt: string;
  options?: unknown[];
  correct_answer?: unknown[];
  marks?: number;
  negative_marks?: number;
  explanation?: string | null;
  section_label?: string | null;
  difficulty?: string | null;
  is_required?: boolean;
  sort_order?: number;
};

export type AdmissionMetTestListItem = {
  id: string;
  institution_id: string;
  code: string;
  title: string;
  description: string | null;
  status: AdmissionMetTestStatus;
  duration_minutes: number;
  pass_mark: number;
  attempts_allowed: number;
  available_from: string | null;
  available_until: string | null;
  auto_submit_on_timeout: boolean;
  randomize_questions: boolean;
  delivery_mode: AdmissionMetDeliveryMode;
  html_source: string | null;
  instructions: string | null;
  camera_required: boolean;
  /** Native camera assessments only. Minutes between still captures. Default 3. */
  snapshot_interval_minutes: 1 | 2 | 3 | 5;
  monitor_tab_switch: boolean;
  monitor_fullscreen: boolean;
  content_version: number;
  created_at: string;
  updated_at: string;
};

export type AdmissionMetTestDetail = AdmissionMetTestListItem & {
  questions: AdmissionMetQuestion[];
};

/**
 * Rows the question editor is ready to store.
 * A trailing blank row from "Add question" is omitted so it cannot reject the
 * questions that already have prompts. An editor with only blank rows is not a
 * request to wipe the bank; the caller must keep that as a validation error.
 * An empty list means every question was removed.
 */
export function questionsReadyToSave(questions: AdmissionMetQuestion[]): AdmissionMetQuestion[] {
  return questions
    .filter((question) => question.prompt.trim().length > 0)
    .map((question, index) => ({
      ...question,
      prompt: question.prompt.trim(),
      sort_order: index,
    }));
}
