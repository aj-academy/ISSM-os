import { assessmentInstantToFormParts } from "@/lib/academic/assessment-form";
import {
  isAcademicAssessmentType,
  isAcademicAssessmentVisibleToStudent,
} from "@/lib/academic/assessment-lifecycle";
import { isCivilDate } from "@/lib/academic/faculty-access";
import { isValidIanaTimeZone, utcIsoToCivilDateTime } from "@/lib/placement/institution-datetime";
import { addCivilDays } from "@/lib/timetable/day-of-week";
import type {
  AcademicAssessment,
  AcademicAssessmentStatus,
  AcademicAssessmentType,
} from "@/types/academic-assessments";

export const STUDENT_ASSESSMENTS_PATH = "/academics/student/assessments";

/** The only scope a Student's Assessment queries may use; it always comes from the enrolment. */
export type StudentAssessmentScope = {
  institutionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
};

export type StudentEnrolmentContext = StudentAssessmentScope & {
  programmeLabel: string;
  batchLabel: string;
  semesterLabel: string;
  sectionLabel: string;
};

export type StudentAccessProfile = { id: string; institution_id: string; status: string };

type Embedded = { name?: string | null; code?: string | null } | null;

/** Row shape of the read-only student_academic_enrolments query with master labels embedded. */
export type StudentEnrolmentRow = {
  id: string;
  institution_id: string;
  student_profile_id: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  status: string;
  programmes?: Embedded | Embedded[];
  batches?: Embedded | Embedded[];
  semesters?: Embedded | Embedded[];
  sections?: Embedded | Embedded[];
};

export type StudentAssessmentAccess =
  | { state: "NO_PROFILE" }
  | { state: "INACTIVE_PROFILE" }
  | { state: "NO_ACTIVE_ENROLMENT" }
  | { state: "READY"; enrolment: StudentEnrolmentContext };

export const STUDENT_ACCESS_MESSAGES: Record<
  Exclude<StudentAssessmentAccess["state"], "READY">,
  string
> = {
  NO_PROFILE: "Your student profile has not been set up yet. Contact the academic office.",
  INACTIVE_PROFILE: "Your student profile is not active. Contact the academic office for help.",
  NO_ACTIVE_ENROLMENT:
    "You do not have an active academic enrolment. Assessments appear once you are enrolled in a section.",
};

function embedded(value: Embedded | Embedded[] | undefined) {
  const row = Array.isArray(value) ? value[0] : value;
  return row ?? null;
}

function nameOf(value: Embedded | Embedded[] | undefined) {
  return embedded(value)?.name?.trim() || "—";
}

function codeAndName(value: Embedded | Embedded[] | undefined) {
  const row = embedded(value);
  const name = row?.name?.trim();
  const code = row?.code?.trim();
  if (code && name) return `${code} — ${name}`;
  return name || code || "—";
}

/**
 * ACTIVE profile plus exactly one ACTIVE enrolment in the profile's institution.
 * CLOSED enrolments never count; an ambiguous set of ACTIVE enrolments fails closed.
 */
export function resolveStudentAssessmentAccess(
  profile: StudentAccessProfile | null,
  rows: readonly StudentEnrolmentRow[],
): StudentAssessmentAccess {
  if (!profile) return { state: "NO_PROFILE" };
  if (profile.status !== "ACTIVE") return { state: "INACTIVE_PROFILE" };
  const active = rows.filter(
    (row) =>
      row.student_profile_id === profile.id &&
      row.status === "ACTIVE" &&
      row.institution_id === profile.institution_id,
  );
  if (active.length !== 1) return { state: "NO_ACTIVE_ENROLMENT" };
  const [row] = active;
  return {
    state: "READY",
    enrolment: {
      institutionId: row.institution_id,
      programmeId: row.programme_id,
      batchId: row.batch_id,
      semesterId: row.semester_id,
      sectionId: row.section_id,
      programmeLabel: codeAndName(row.programmes),
      batchLabel: nameOf(row.batches),
      semesterLabel: nameOf(row.semesters),
      sectionLabel: nameOf(row.sections),
    },
  };
}

export function studentAssessmentScope(enrolment: StudentEnrolmentContext): StudentAssessmentScope {
  return {
    institutionId: enrolment.institutionId,
    programmeId: enrolment.programmeId,
    batchId: enrolment.batchId,
    semesterId: enrolment.semesterId,
    sectionId: enrolment.sectionId,
  };
}

export function studentAccessNotice(access: StudentAssessmentAccess | null) {
  return access && access.state !== "READY" ? STUDENT_ACCESS_MESSAGES[access.state] : null;
}

export function studentEnrolmentLabel(enrolment: StudentEnrolmentContext) {
  return `${enrolment.programmeLabel} · ${enrolment.batchLabel} · ${enrolment.semesterLabel} · Section ${enrolment.sectionLabel}`;
}

/** What the read-only Student service returns; scope ids let the loader re-check visibility. */
export type StudentAssessmentRecord = Pick<
  AcademicAssessment,
  | "id"
  | "institution_id"
  | "programme_id"
  | "batch_id"
  | "semester_id"
  | "section_id"
  | "subject_id"
  | "title"
  | "assessment_type"
  | "status"
  | "starts_at"
  | "ends_at"
  | "maximum_marks"
  | "instructions"
  | "cancellation_reason"
  | "student_visible_at"
> & {
  subjectLabel: string;
  programmeLabel: string;
  batchLabel: string;
  semesterLabel: string;
  sectionLabel: string;
};

/**
 * Phase A roster rule: exact five-field scope, SCHEDULED/COMPLETED/CANCELLED only,
 * and student_visible_at set, so DRAFTs and never-scheduled cancellations stay hidden.
 */
export function isStudentAssessmentVisible(
  record: StudentAssessmentRecord,
  access: StudentAssessmentAccess | null,
) {
  if (access?.state !== "READY") return false;
  const { enrolment } = access;
  return isAcademicAssessmentVisibleToStudent(record, {
    institution_id: enrolment.institutionId,
    programme_id: enrolment.programmeId,
    batch_id: enrolment.batchId,
    semester_id: enrolment.semesterId,
    section_id: enrolment.sectionId,
    enrolment_status: "ACTIVE",
    student_profile_status: "ACTIVE",
  });
}

/** Display row: no staff, audit or scope identifiers beyond the subject filter value. */
export type StudentAssessmentListItem = {
  id: string;
  title: string;
  assessmentType: AcademicAssessmentType;
  status: AcademicAssessmentStatus;
  subjectId: string;
  subjectLabel: string;
  startsAt: string;
  endsAt: string | null;
  maximumMarks: number;
  hasInstructions: boolean;
};

export type StudentAssessmentDetail = Omit<StudentAssessmentListItem, "subjectId" | "hasInstructions"> & {
  programmeLabel: string;
  batchLabel: string;
  semesterLabel: string;
  sectionLabel: string;
  instructions: string | null;
  cancellationReason: string | null;
};

export function toStudentAssessmentItem(record: StudentAssessmentRecord): StudentAssessmentListItem {
  return {
    id: record.id,
    title: record.title,
    assessmentType: record.assessment_type,
    status: record.status,
    subjectId: record.subject_id,
    subjectLabel: record.subjectLabel,
    startsAt: record.starts_at,
    endsAt: record.ends_at,
    maximumMarks: record.maximum_marks,
    hasInstructions: (record.instructions?.trim() ?? "") !== "",
  };
}

export function toStudentAssessmentDetail(record: StudentAssessmentRecord): StudentAssessmentDetail {
  return {
    id: record.id,
    title: record.title,
    assessmentType: record.assessment_type,
    status: record.status,
    subjectLabel: record.subjectLabel,
    startsAt: record.starts_at,
    endsAt: record.ends_at,
    maximumMarks: record.maximum_marks,
    programmeLabel: record.programmeLabel,
    batchLabel: record.batchLabel,
    semesterLabel: record.semesterLabel,
    sectionLabel: record.sectionLabel,
    instructions: record.instructions?.trim() ? record.instructions : null,
    cancellationReason: record.status === "CANCELLED" ? record.cancellation_reason : null,
  };
}

export const STUDENT_ASSESSMENT_VIEWS = ["upcoming", "completed", "cancelled", "all"] as const;
export type StudentAssessmentView = (typeof STUDENT_ASSESSMENT_VIEWS)[number];

export const STUDENT_ASSESSMENT_VIEW_LABELS: Record<StudentAssessmentView, string> = {
  upcoming: "Upcoming",
  completed: "Completed",
  cancelled: "Cancelled",
  all: "All",
};

export type StudentAssessmentFilters = {
  view: StudentAssessmentView;
  search: string;
  assessmentType: AcademicAssessmentType | "";
  subjectId: string;
  fromDate: string;
  toDate: string;
};

export const EMPTY_STUDENT_ASSESSMENT_FILTERS: StudentAssessmentFilters = {
  view: "upcoming",
  search: "",
  assessmentType: "",
  subjectId: "",
  fromDate: "",
  toDate: "",
};

type SearchParams = Record<string, string | string[] | undefined>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function first(params: SearchParams, key: string) {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/**
 * Reads only the Student-safe keys. Scope keys (institution, programme, batch,
 * semester, section, student) are never read, so a URL cannot widen the scope.
 */
export function parseStudentAssessmentFilters(params: SearchParams): {
  filters: StudentAssessmentFilters;
  error: string | null;
} {
  const view = first(params, "view");
  const type = first(params, "type");
  const subjectId = first(params, "subjectId");
  const fromDate = isCivilDate(first(params, "from")) ? first(params, "from") : "";
  const toDate = isCivilDate(first(params, "to")) ? first(params, "to") : "";
  const filters: StudentAssessmentFilters = {
    view: (STUDENT_ASSESSMENT_VIEWS as readonly string[]).includes(view)
      ? (view as StudentAssessmentView)
      : "upcoming",
    search: first(params, "q").slice(0, 120),
    assessmentType: isAcademicAssessmentType(type) ? type : "",
    subjectId: UUID_RE.test(subjectId) ? subjectId : "",
    fromDate,
    toDate,
  };
  const error =
    fromDate && toDate && fromDate > toDate ? "The From date cannot be after the To date." : null;
  return { filters, error };
}

export function hasActiveStudentAssessmentFilters(filters: StudentAssessmentFilters) {
  return (
    filters.search !== "" ||
    filters.assessmentType !== "" ||
    filters.subjectId !== "" ||
    filters.fromDate !== "" ||
    filters.toDate !== ""
  );
}

export function studentAssessmentListHref(
  filters: StudentAssessmentFilters,
  overrides: Partial<StudentAssessmentFilters> = {},
) {
  const next = { ...filters, ...overrides };
  const query = new URLSearchParams();
  if (next.view !== "upcoming") query.set("view", next.view);
  const entries: Array<[string, string]> = [
    ["q", next.search],
    ["type", next.assessmentType],
    ["subjectId", next.subjectId],
    ["from", next.fromDate],
    ["to", next.toDate],
  ];
  for (const [key, value] of entries) {
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  return qs ? `${STUDENT_ASSESSMENTS_PATH}?${qs}` : STUDENT_ASSESSMENTS_PATH;
}

/** SCHEDULED and not yet finished: before its end time, or before its start when there is no end. */
export function isUpcomingStudentAssessment(
  item: Pick<StudentAssessmentListItem, "status" | "startsAt" | "endsAt">,
  nowIso: string,
) {
  if (item.status !== "SCHEDULED") return false;
  const finish = Date.parse(item.endsAt ?? item.startsAt);
  return Number.isFinite(finish) && finish >= Date.parse(nowIso);
}

export function studentAssessmentInView(
  item: StudentAssessmentListItem,
  view: StudentAssessmentView,
  nowIso: string,
) {
  switch (view) {
    case "upcoming":
      return isUpcomingStudentAssessment(item, nowIso);
    case "completed":
      return item.status === "COMPLETED";
    case "cancelled":
      return item.status === "CANCELLED";
    default:
      return true;
  }
}

export type StudentAssessmentSummary = { upcoming: number; completed: number; cancelled: number };

export function summarizeStudentAssessments(
  items: readonly StudentAssessmentListItem[],
  nowIso: string,
): StudentAssessmentSummary {
  return {
    upcoming: items.filter((item) => isUpcomingStudentAssessment(item, nowIso)).length,
    completed: items.filter((item) => item.status === "COMPLETED").length,
    cancelled: items.filter((item) => item.status === "CANCELLED").length,
  };
}

/** Upcoming soonest first; every other view most recent first. */
export function filterStudentAssessments(
  items: readonly StudentAssessmentListItem[],
  filters: StudentAssessmentFilters,
  nowIso: string,
  timeZone: string | null,
) {
  const search = filters.search.toLowerCase();
  const dated = filters.fromDate !== "" || filters.toDate !== "";
  const result = items.filter((item) => {
    if (!studentAssessmentInView(item, filters.view, nowIso)) return false;
    if (search && !`${item.title} ${item.subjectLabel}`.toLowerCase().includes(search)) return false;
    if (filters.assessmentType && item.assessmentType !== filters.assessmentType) return false;
    if (filters.subjectId && item.subjectId !== filters.subjectId) return false;
    if (dated) {
      const date = assessmentInstantToFormParts(item.startsAt, timeZone).date;
      if (!date) return false;
      if (filters.fromDate && date < filters.fromDate) return false;
      if (filters.toDate && date > filters.toDate) return false;
    }
    return true;
  });
  const direction = filters.view === "upcoming" ? 1 : -1;
  return result.sort((a, b) => direction * (Date.parse(a.startsAt) - Date.parse(b.startsAt)));
}

export function studentSubjectOptions(items: readonly StudentAssessmentListItem[]) {
  const subjects = new Map<string, string>();
  for (const item of items) subjects.set(item.subjectId, item.subjectLabel);
  return [...subjects]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function validZone(timeZone: string | null): timeZone is string {
  return !!timeZone && isValidIanaTimeZone(timeZone);
}

export function formatStudentAssessmentDate(iso: string | null, timeZone: string | null) {
  if (!iso || !validZone(timeZone) || Number.isNaN(Date.parse(iso))) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone, dateStyle: "medium" }).format(new Date(iso));
}

export function formatStudentAssessmentTime(iso: string | null, timeZone: string | null) {
  if (!iso || !validZone(timeZone) || Number.isNaN(Date.parse(iso))) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone, timeStyle: "short", hourCycle: "h23" }).format(
    new Date(iso),
  );
}

/** "Today" / "Tomorrow" in institution time; null when the timezone is unknown or it is later. */
export function studentAssessmentDayLabel(startsAt: string, nowIso: string, timeZone: string | null) {
  if (!validZone(timeZone)) return null;
  const start = utcIsoToCivilDateTime(startsAt, timeZone).slice(0, 10);
  const today = utcIsoToCivilDateTime(nowIso, timeZone).slice(0, 10);
  if (!isCivilDate(start) || !isCivilDate(today)) return null;
  if (start === today) return "Today";
  if (start === addCivilDays(today, 1)) return "Tomorrow";
  return null;
}
