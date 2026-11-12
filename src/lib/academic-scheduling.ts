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
