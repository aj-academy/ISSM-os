/** Client-safe MET builder constants/types (no server-only imports). */

/**
 * Student-facing MET runner is live: token page `/met/[token]`, server-side
 * start/autosave/submit RPCs, and "Send MET" on the application Assessment tab.
 */
export const MET_RUNNER_READY = true;

export type AdmissionMetTestStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";

export type AdmissionMetQuestionType = "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "NUMBER" | "SHORT_TEXT";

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
  created_at: string;
  updated_at: string;
};

export type AdmissionMetTestDetail = AdmissionMetTestListItem & {
  questions: AdmissionMetQuestion[];
};
