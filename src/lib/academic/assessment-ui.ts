import {
  ACADEMIC_ASSESSMENT_ACTION_RULES,
  academicAssessmentActionAllowedForRole,
  isAcademicAssessmentShownToStudents,
  isAcademicAssessmentStatus,
  isAcademicAssessmentType,
} from "@/lib/academic/assessment-lifecycle";
import {
  isCompletionPendingAssessment,
  isUpcomingAssessment,
} from "@/lib/academic/assessment-upcoming";
import { isCivilDate } from "@/lib/academic/faculty-access";
import {
  ACADEMIC_ASSESSMENT_STATUS_LABELS,
  ACADEMIC_ASSESSMENT_TYPE_LABELS,
  type AcademicAssessmentAction,
  type AcademicAssessmentActorRole,
  type AcademicAssessmentStatus,
  type AcademicAssessmentType,
} from "@/types/academic-assessments";

export const ADMIN_ASSESSMENTS_PATH = "/academics/admin/assessments";
export const COORDINATOR_ASSESSMENTS_PATH = "/academics/coordinator/assessments";
export const FACULTY_ASSESSMENTS_PATH = "/academics/faculty/assessments";

export type AssessmentWorkspaceRole = AcademicAssessmentActorRole;
/** Roles whose workspace is scoped by master data rather than by personal teaching assignments. */
export type AssessmentManagerRole = Exclude<AssessmentWorkspaceRole, "FACULTY">;

/** Display-ready row; master labels are resolved server-side so no UUIDs reach the table. */
export type AssessmentListItem = {
  id: string;
  title: string;
  assessmentType: AcademicAssessmentType;
  status: AcademicAssessmentStatus;
  subjectLabel: string;
  programmeLabel: string;
  batchLabel: string;
  semesterLabel: string;
  sectionLabel: string;
  startsAt: string;
  endsAt: string | null;
  maximumMarks: number;
  studentVisibleAt: string | null;
  marksStatus?: "DRAFT" | "SUBMITTED" | "LOCKED" | null;
  resultsPublishedAt?: string | null;
};

export type AssessmentDetail = AssessmentListItem & {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string;
  instructions: string | null;
  cancellationReason: string | null;
  createdByLabel: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AssessmentSummaryCounts = {
  total: number;
  draft: number;
  scheduled: number;
  upcoming: number;
  /** Derived UI count: SCHEDULED past its finish time. Not a stored status. */
  completionPending: number;
  completed: number;
  cancelled: number;
};

export const EMPTY_ASSESSMENT_SUMMARY: AssessmentSummaryCounts = {
  total: 0,
  draft: 0,
  scheduled: 0,
  upcoming: 0,
  completionPending: 0,
  completed: 0,
  cancelled: 0,
};

export function summarizeAssessments(
  items: ReadonlyArray<Pick<AssessmentListItem, "status" | "startsAt"> & { endsAt?: string | null }>,
  nowIso: string,
): AssessmentSummaryCounts {
  const counts = { ...EMPTY_ASSESSMENT_SUMMARY };
  for (const item of items) {
    counts.total += 1;
    if (item.status === "DRAFT") counts.draft += 1;
    if (item.status === "COMPLETED") counts.completed += 1;
    if (item.status === "CANCELLED") counts.cancelled += 1;
    if (item.status === "SCHEDULED") {
      counts.scheduled += 1;
      if (isUpcomingAssessment(item, nowIso)) counts.upcoming += 1;
      if (isCompletionPendingAssessment(item, nowIso)) counts.completionPending += 1;
    }
  }
  return counts;
}

export function assessmentTypeLabel(type: AcademicAssessmentType) {
  return ACADEMIC_ASSESSMENT_TYPE_LABELS[type];
}

export function assessmentStatusLabel(status: AcademicAssessmentStatus) {
  return ACADEMIC_ASSESSMENT_STATUS_LABELS[status];
}

export function formatAssessmentMaximumMarks(value: number) {
  if (!Number.isFinite(value)) return "—";
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

export function assessmentStudentVisibilityLabel(
  item: Pick<AssessmentListItem, "status" | "studentVisibleAt">,
) {
  if (isAcademicAssessmentShownToStudents({ status: item.status, student_visible_at: item.studentVisibleAt })) {
    return "Visible to students";
  }
  if (item.status === "CANCELLED") {
    return "Hidden from students (cancelled before scheduling)";
  }
  return "Hidden from students until scheduled";
}

export type AssessmentMutationAction = Exclude<AcademicAssessmentAction, "CREATE">;
export type AssessmentRowAction = "VIEW" | AssessmentMutationAction;

const MUTATION_ACTION_ORDER: readonly AssessmentMutationAction[] = [
  "UPDATE_DRAFT",
  "SCHEDULE",
  "RESCHEDULE",
  "COMPLETE",
  "CANCEL",
];

export const ASSESSMENT_ACTION_LABELS: Record<AssessmentRowAction, string> = {
  VIEW: "View",
  UPDATE_DRAFT: "Edit",
  SCHEDULE: "Schedule",
  RESCHEDULE: "Reschedule",
  COMPLETE: "Complete",
  CANCEL: "Cancel",
};

/** Mutations offered for a status, derived from the lifecycle rules and role matrix. */
export function availableAssessmentMutations(
  status: AcademicAssessmentStatus,
  role: AcademicAssessmentActorRole,
): AssessmentMutationAction[] {
  return MUTATION_ACTION_ORDER.filter(
    (action) =>
      ACADEMIC_ASSESSMENT_ACTION_RULES[action].from.includes(status) &&
      academicAssessmentActionAllowedForRole(action, role),
  );
}

export function assessmentRowActions(
  status: AcademicAssessmentStatus,
  role: AcademicAssessmentActorRole,
): AssessmentRowAction[] {
  return ["VIEW", ...availableAssessmentMutations(status, role)];
}

export function canCreateAssessment(role: AcademicAssessmentActorRole) {
  return academicAssessmentActionAllowedForRole("CREATE", role);
}

const ACTION_QUERY: Record<Exclude<AssessmentMutationAction, "UPDATE_DRAFT">, string> = {
  SCHEDULE: "schedule",
  RESCHEDULE: "reschedule",
  COMPLETE: "complete",
  CANCEL: "cancel",
};

export type AssessmentDialogAction = Exclude<AssessmentMutationAction, "UPDATE_DRAFT">;

export function assessmentActionHref(basePath: string, id: string, action: AssessmentRowAction) {
  const detail = `${basePath}/${encodeURIComponent(id)}`;
  if (action === "VIEW") return detail;
  if (action === "UPDATE_DRAFT") return `${detail}?mode=edit`;
  return `${detail}?action=${ACTION_QUERY[action]}`;
}

/** Draft create → question builder step (Admissions Assessment Center parity). */
export function assessmentBuildHref(basePath: string, id: string) {
  return `${basePath}/${encodeURIComponent(id)}?mode=edit&step=build`;
}

export function parseAssessmentDialogAction(value: unknown): AssessmentDialogAction | null {
  const match = (Object.entries(ACTION_QUERY) as Array<[AssessmentDialogAction, string]>).find(
    ([, query]) => query === value,
  );
  return match ? match[0] : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEARCH_MAX_LENGTH = 120;

export type AssessmentListFilters = {
  search: string;
  status: AcademicAssessmentStatus | "";
  assessmentType: AcademicAssessmentType | "";
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string;
  fromDate: string;
  toDate: string;
  page: number;
};

export const EMPTY_ASSESSMENT_FILTERS: AssessmentListFilters = {
  search: "",
  status: "",
  assessmentType: "",
  programmeId: "",
  batchId: "",
  semesterId: "",
  sectionId: "",
  subjectId: "",
  fromDate: "",
  toDate: "",
  page: 1,
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(params: SearchParams, key: string) {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export function isAssessmentRecordId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function uuidOrEmpty(value: string) {
  return isAssessmentRecordId(value) ? value : "";
}

/** Unknown or malformed values are dropped rather than forwarded to a query. */
export function parseAssessmentListFilters(params: SearchParams): {
  filters: AssessmentListFilters;
  error: string | null;
} {
  const status = first(params, "status");
  const type = first(params, "type");
  const page = Number.parseInt(first(params, "page"), 10);
  const fromDate = isCivilDate(first(params, "from")) ? first(params, "from") : "";
  const toDate = isCivilDate(first(params, "to")) ? first(params, "to") : "";
  const filters: AssessmentListFilters = {
    search: first(params, "q").slice(0, SEARCH_MAX_LENGTH),
    status: isAcademicAssessmentStatus(status) ? status : "",
    assessmentType: isAcademicAssessmentType(type) ? type : "",
    programmeId: uuidOrEmpty(first(params, "programmeId")),
    batchId: uuidOrEmpty(first(params, "batchId")),
    semesterId: uuidOrEmpty(first(params, "semesterId")),
    sectionId: uuidOrEmpty(first(params, "sectionId")),
    subjectId: uuidOrEmpty(first(params, "subjectId")),
    fromDate,
    toDate,
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
  const error =
    fromDate && toDate && fromDate > toDate ? "The From date cannot be after the To date." : null;
  return { filters, error };
}

export function hasActiveAssessmentFilters(filters: AssessmentListFilters) {
  return (
    filters.search !== "" ||
    filters.status !== "" ||
    filters.assessmentType !== "" ||
    filters.programmeId !== "" ||
    filters.batchId !== "" ||
    filters.semesterId !== "" ||
    filters.sectionId !== "" ||
    filters.subjectId !== "" ||
    filters.fromDate !== "" ||
    filters.toDate !== ""
  );
}

export function assessmentListHref(
  basePath: string,
  filters: AssessmentListFilters,
  overrides: Partial<AssessmentListFilters> = {},
) {
  const next = { ...filters, ...overrides };
  const query = new URLSearchParams();
  const entries: Array<[string, string]> = [
    ["q", next.search],
    ["status", next.status],
    ["type", next.assessmentType],
    ["programmeId", next.programmeId],
    ["batchId", next.batchId],
    ["semesterId", next.semesterId],
    ["sectionId", next.sectionId],
    ["subjectId", next.subjectId],
    ["from", next.fromDate],
    ["to", next.toDate],
  ];
  for (const [key, value] of entries) {
    if (value) query.set(key, value);
  }
  if (next.page > 1) query.set("page", String(next.page));
  const qs = query.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
