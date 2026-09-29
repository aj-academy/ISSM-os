import type {
  StudentAssessmentRecord,
  StudentAssessmentScope,
} from "@/lib/academic/assessment-student";
import type {
  AssessmentDetail,
  AssessmentListFilters,
  AssessmentListItem,
  AssessmentSummaryCounts,
} from "@/lib/academic/assessment-ui";
import type {
  CancelAcademicAssessmentInput,
  CreateAcademicAssessmentInput,
  RescheduleAcademicAssessmentInput,
  UpdateDraftAcademicAssessmentInput,
} from "@/lib/validation/academic-assessments";

/**
 * UNAVAILABLE means persistence is not wired yet; callers must not present it
 * as success or as an empty-but-real dataset.
 */
export type AssessmentPersistenceState = "READY" | "UNAVAILABLE";

export type AssessmentListResult = {
  persistence: AssessmentPersistenceState;
  items: AssessmentListItem[];
  summary: AssessmentSummaryCounts;
  total: number;
  page: number;
  pageCount: number;
};

export type AssessmentDetailResult = {
  persistence: AssessmentPersistenceState;
  assessment: AssessmentDetail | null;
};

export type AssessmentMutationErrorCode =
  | "UNAVAILABLE"
  | "VALIDATION_ERROR"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT";

export type AssessmentMutationResult =
  | { ok: true; id: string }
  | {
      ok: false;
      code: AssessmentMutationErrorCode;
      message: string;
      fieldErrors?: Record<string, string>;
    };

export type CreateAssessmentRequest = CreateAcademicAssessmentInput & {
  /** Save & Schedule: create the draft and schedule it in one request. */
  scheduleOnCreate: boolean;
};

export interface AcademicAssessmentService {
  listAssessments(filters: AssessmentListFilters): Promise<AssessmentListResult>;
  getAssessment(id: string): Promise<AssessmentDetailResult>;
  createAssessment(input: CreateAssessmentRequest): Promise<AssessmentMutationResult>;
  updateAssessmentDraft(input: UpdateDraftAcademicAssessmentInput): Promise<AssessmentMutationResult>;
  scheduleAssessment(input: { id: string }): Promise<AssessmentMutationResult>;
  rescheduleAssessment(input: RescheduleAcademicAssessmentInput): Promise<AssessmentMutationResult>;
  completeAssessment(input: { id: string }): Promise<AssessmentMutationResult>;
  cancelAssessment(input: CancelAcademicAssessmentInput): Promise<AssessmentMutationResult>;
}

/**
 * Faculty operations. Every call is re-authorized server-side against the caller's
 * exact teaching assignment on the relevant date; there is deliberately no cancel.
 */
export interface FacultyAssessmentService {
  listMyAssessments(filters: AssessmentListFilters): Promise<AssessmentListResult>;
  getMyAssessment(id: string): Promise<AssessmentDetailResult>;
  createAssessment(input: CreateAssessmentRequest): Promise<AssessmentMutationResult>;
  updateAssessmentDraft(input: UpdateDraftAcademicAssessmentInput): Promise<AssessmentMutationResult>;
  scheduleAssessment(input: { id: string }): Promise<AssessmentMutationResult>;
  rescheduleAssessment(input: RescheduleAcademicAssessmentInput): Promise<AssessmentMutationResult>;
  completeAssessment(input: { id: string }): Promise<AssessmentMutationResult>;
}

export type StudentAssessmentRecordList = {
  persistence: AssessmentPersistenceState;
  records: StudentAssessmentRecord[];
};

export type StudentAssessmentRecordResult = {
  persistence: AssessmentPersistenceState;
  record: StudentAssessmentRecord | null;
};

/**
 * Read-only. The scope always comes from the caller's resolved ACTIVE enrolment,
 * never from request input; there are deliberately no mutation operations.
 */
export interface StudentAssessmentService {
  listMyAssessments(scope: StudentAssessmentScope): Promise<StudentAssessmentRecordList>;
  getMyAssessment(scope: StudentAssessmentScope, id: string): Promise<StudentAssessmentRecordResult>;
}

/**
 * Calendar / operational list shape for UI preparation. Persistence remains
 * UNAVAILABLE until Assessment schema exists; callers must not fake rows.
 */
export type AssessmentCalendarQuery = {
  /** Institution civil month YYYY-MM, or omit for current month. */
  month?: string;
  ops?: "all" | "today" | "week" | "upcoming" | "pending" | "completed" | "cancelled";
};

/**
 * Operational report query. Rows must already be role-scoped; filters never
 * expand institution / coordinator / faculty / student boundaries.
 */
export type AssessmentReportQuery = {
  kind?:
    | "overview"
    | "upcoming"
    | "by_subject"
    | "by_section"
    | "by_type"
    | "completion"
    | "completion_pending"
    | "cancelled"
    | "activity";
} & Partial<AssessmentListFilters>;

/**
 * Notification intent returned by future mutation adapters.
 * Phase E defines the contract only — no delivery, no fake success.
 */
export type AssessmentNotificationIntentResult = {
  /** Null when the action should not notify (e.g. COMPLETE currently off). */
  intent: {
    eventKey: "ASSESSMENT_CREATED" | "ASSESSMENT_UPDATED";
    title: string;
    body: string;
  } | null;
};

/** Client-side handler surface the form and action components accept. */
export type AssessmentFormSubmitHandler = (
  request:
    | { mode: "create"; input: CreateAssessmentRequest }
    | { mode: "edit"; input: UpdateDraftAcademicAssessmentInput },
) => Promise<AssessmentMutationResult>;

export type AssessmentActionHandlers = {
  schedule?: (input: { id: string }) => Promise<AssessmentMutationResult>;
  reschedule?: (input: RescheduleAcademicAssessmentInput) => Promise<AssessmentMutationResult>;
  complete?: (input: { id: string }) => Promise<AssessmentMutationResult>;
  cancel?: (input: CancelAcademicAssessmentInput) => Promise<AssessmentMutationResult>;
};

export type FacultyAssessmentActionHandlers = Omit<AssessmentActionHandlers, "cancel">;
