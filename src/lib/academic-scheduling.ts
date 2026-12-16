export const ACADEMIC_SCHEDULING_STEPS = [
  "class",
  "allocate",
  "timetable",
  "review",
] as const;

export type AcademicSchedulingStep = (typeof ACADEMIC_SCHEDULING_STEPS)[number];

export type AcademicSchedulingContext = {
  programmeId: string;
  academicYearId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
};

export const ACADEMIC_SCHEDULING_STEP_META: Record<
  AcademicSchedulingStep,
  { label: string; short: string; index: number }
> = {
  class: { label: "Class", short: "Class", index: 0 },
  allocate: { label: "Subject & Faculty", short: "Allocate", index: 1 },
  timetable: { label: "Timetable", short: "Timetable", index: 2 },
  review: { label: "Review", short: "Review", index: 3 },
};

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export function parseAcademicSchedulingStep(
  input: Record<string, string | string[] | undefined>,
): AcademicSchedulingStep {
  const raw = first(input.step);
  if ((ACADEMIC_SCHEDULING_STEPS as readonly string[]).includes(raw)) {
    return raw as AcademicSchedulingStep;
  }
  return "class";
}

export function parseAcademicSchedulingContext(
  input: Record<string, string | string[] | undefined>,
): AcademicSchedulingContext {
  return {
    programmeId: first(input.programmeId),
    academicYearId: first(input.academicYearId),
    batchId: first(input.batchId),
    semesterId: first(input.semesterId),
    sectionId: first(input.sectionId),
  };
}

export function hasCompleteClassContext(context: AcademicSchedulingContext) {
  return Boolean(
    context.programmeId &&
      context.academicYearId &&
      context.batchId &&
      context.semesterId &&
      context.sectionId,
  );
}

type SchedulingCohort = { id: string; programmeId: string; academicYearId?: string | null };

/**
 * Academic Setup stores a batch for each programme and academic year.
 * Creating an academic year with a programme inserts that cohort.
 * Scheduling can hide the batch field only when the match is exactly one row.
 */
export function batchesForSchedulingYear<T extends SchedulingCohort>(
  batches: T[],
  programmeId: string,
  academicYearId: string,
) {
  if (!programmeId || !academicYearId) return [];
  return batches.filter(
    (row) => row.programmeId === programmeId && row.academicYearId === academicYearId,
  );
}

/**
 * Academic Year UI resolves the internal programme cohort (batch_id).
 * Exactly one linked batch is required — never silently pick among many.
 */
export function resolveUniqueBatchForAcademicYear<T extends SchedulingCohort>(
  batches: T[],
  programmeId: string,
  academicYearId: string,
):
  | { ok: true; batchId: string; batch: T }
  | { ok: false; reason: "missing" | "ambiguous"; count: number } {
  const matches = batchesForSchedulingYear(batches, programmeId, academicYearId);
  if (matches.length === 1) {
    return { ok: true, batchId: matches[0]!.id, batch: matches[0]! };
  }
  if (matches.length === 0) {
    return { ok: false, reason: "missing", count: 0 };
  }
  return { ok: false, reason: "ambiguous", count: matches.length };
}

export function schedulingHref(
  basePath: string,
  step: AcademicSchedulingStep,
  context: Partial<AcademicSchedulingContext>,
  extra: Record<string, string | undefined> = {},
) {
  const params = new URLSearchParams();
  params.set("step", step);
  for (const key of [
    "programmeId",
    "academicYearId",
    "batchId",
    "semesterId",
    "sectionId",
  ] as const) {
    const value = context[key];
    if (value) params.set(key, value);
  }
  for (const [key, value] of Object.entries(extra)) {
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function resolveSchedulingStep(
  requested: AcademicSchedulingStep,
  context: AcademicSchedulingContext,
): AcademicSchedulingStep {
  if (requested === "class") return "class";
  if (!hasCompleteClassContext(context)) return "class";
  return requested;
}

/** Bounded continuation for scheduling reads. Five pages of the max page size is 500 rows. */
export const SCHEDULING_READ_PAGE_CAP = 5;

export function shouldContinueBoundedRead(input: {
  page: number;
  pageCap: number;
  pageCount: number;
  pageSize: number;
  loaded: number;
  total: number | null;
}) {
  if (input.pageCount === 0) return { continue: false, truncated: false };
  if (input.total != null && input.loaded >= input.total) return { continue: false, truncated: false };
  if (input.pageCount < input.pageSize) return { continue: false, truncated: false };
  if (input.page >= input.pageCap) {
    return { continue: false, truncated: input.total == null || input.loaded < input.total };
  }
  return { continue: true, truncated: false };
}

export type SchedulingStepState = "complete" | "incomplete" | "error";

export function subjectsForSchedulingClass<
  T extends { programmeId?: string; semesterId?: string | null },
>(subjects: T[], context: Pick<AcademicSchedulingContext, "programmeId" | "semesterId">) {
  return subjects.filter((row) => {
    if (row.programmeId && row.programmeId !== context.programmeId) return false;
    if (row.semesterId && row.semesterId !== context.semesterId) return false;
    return true;
  });
}

export function countAssignedSchedulingSubjects(
  subjects: Array<{ id: string }>,
  assignments: Array<{
    assignmentType: string;
    status: string;
    subjectId: string | null;
    sectionId?: string | null;
  }>,
  sectionId: string,
) {
  const assigned = new Set(
    assignments
      .filter(
        (row) =>
          row.assignmentType === "SUBJECT" &&
          row.status === "ACTIVE" &&
          Boolean(row.subjectId) &&
          (!row.sectionId || row.sectionId === sectionId),
      )
      .map((row) => row.subjectId as string),
  );
  return subjects.filter((row) => assigned.has(row.id)).length;
}

export function deriveSchedulingProgress(input: {
  contextComplete: boolean;
  loadError: boolean;
  subjectCount: number;
  assignedSubjectCount: number;
  timetableEntryCount: number;
}): Record<AcademicSchedulingStep, SchedulingStepState> {
  const classState: SchedulingStepState = input.contextComplete ? "complete" : "incomplete";
  const allocateState: SchedulingStepState = !input.contextComplete
    ? "incomplete"
    : input.loadError
      ? "error"
      : input.subjectCount > 0 && input.assignedSubjectCount >= input.subjectCount
        ? "complete"
        : "incomplete";
  const timetableState: SchedulingStepState = !input.contextComplete
    ? "incomplete"
    : input.loadError
      ? "error"
      : input.timetableEntryCount > 0
        ? "complete"
        : "incomplete";
  const reviewState: SchedulingStepState =
    input.contextComplete && input.loadError
      ? "error"
      : allocateState === "complete" && timetableState === "complete"
        ? "complete"
        : "incomplete";
  return {
    class: classState,
    allocate: allocateState,
    timetable: timetableState,
    review: reviewState,
  };
}
