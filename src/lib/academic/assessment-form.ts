import type { z } from "zod";
import {
  cancelAcademicAssessmentSchema,
  createAcademicAssessmentSchema,
  rescheduleAcademicAssessmentSchema,
  updateDraftAcademicAssessmentSchema,
  zodFieldErrors,
  type CancelAcademicAssessmentInput,
  type CreateAcademicAssessmentInput,
  type RescheduleAcademicAssessmentInput,
  type UpdateDraftAcademicAssessmentInput,
} from "@/lib/validation/academic-assessments";
import { utcIsoToCivilDateTime } from "@/lib/placement/institution-datetime";
import type { AcademicAssessmentType } from "@/types/academic-assessments";
import type { CoordinatorScope } from "@/types/academic-mapping";

type Option = { id: string; label: string };

export type AssessmentScopeOptions = {
  programmes: Option[];
  batches: Array<Option & { programmeId: string }>;
  semesters: Array<Option & { programmeId: string }>;
  sections: Array<Option & { batchId: string; semesterId: string }>;
  subjects: Array<Option & { programmeId: string; semesterId: string | null }>;
};

export const EMPTY_ASSESSMENT_SCOPE_OPTIONS: AssessmentScopeOptions = {
  programmes: [],
  batches: [],
  semesters: [],
  sections: [],
  subjects: [],
};

type ScopeTarget = {
  programmeId: string;
  batchId?: string;
  semesterId?: string;
  sectionId?: string;
};

/**
 * Narrows institution masters to a coordinator's assigned scopes. A null scope
 * dimension covers every value; a dimension absent from the target is not checked.
 */
export function restrictAssessmentScopeOptions(
  options: AssessmentScopeOptions,
  scopes: readonly CoordinatorScope[],
): AssessmentScopeOptions {
  const usable = scopes.filter((scope) => scope.programmeId);
  const allows = (target: ScopeTarget) =>
    usable.some(
      (scope) =>
        scope.programmeId === target.programmeId &&
        (!scope.batchId || target.batchId === undefined || scope.batchId === target.batchId) &&
        (!scope.semesterId ||
          target.semesterId === undefined ||
          scope.semesterId === target.semesterId) &&
        (!scope.sectionId || target.sectionId === undefined || scope.sectionId === target.sectionId),
    );
  const batchProgramme = new Map(options.batches.map((row) => [row.id, row.programmeId]));
  return {
    programmes: options.programmes.filter((row) => allows({ programmeId: row.id })),
    batches: options.batches.filter((row) => allows({ programmeId: row.programmeId, batchId: row.id })),
    semesters: options.semesters.filter((row) =>
      allows({ programmeId: row.programmeId, semesterId: row.id }),
    ),
    sections: options.sections.filter((row) => {
      const programmeId = batchProgramme.get(row.batchId);
      return (
        programmeId !== undefined &&
        allows({
          programmeId,
          batchId: row.batchId,
          semesterId: row.semesterId,
          sectionId: row.id,
        })
      );
    }),
    subjects: options.subjects.filter((row) =>
      allows({ programmeId: row.programmeId, semesterId: row.semesterId ?? undefined }),
    ),
  };
}

export type AssessmentScopeSelection = {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string;
};

export const EMPTY_ASSESSMENT_SCOPE: AssessmentScopeSelection = {
  programmeId: "",
  batchId: "",
  semesterId: "",
  sectionId: "",
  subjectId: "",
};

/** Children valid for the current parents: Programme → Batch → Semester → Section → Subject. */
export function assessmentScopeChoices(
  options: AssessmentScopeOptions,
  selection: AssessmentScopeSelection,
) {
  const { programmeId, batchId, semesterId } = selection;
  return {
    programmes: options.programmes,
    batches: programmeId ? options.batches.filter((row) => row.programmeId === programmeId) : [],
    semesters: programmeId ? options.semesters.filter((row) => row.programmeId === programmeId) : [],
    sections:
      batchId && semesterId
        ? options.sections.filter((row) => row.batchId === batchId && row.semesterId === semesterId)
        : [],
    subjects:
      programmeId && semesterId
        ? options.subjects.filter(
            (row) =>
              row.programmeId === programmeId &&
              (row.semesterId === null || row.semesterId === semesterId),
          )
        : [],
  };
}

/** Clears any selection that is no longer valid under its parents, top-down. */
export function reconcileAssessmentScope(
  options: AssessmentScopeOptions,
  selection: AssessmentScopeSelection,
): AssessmentScopeSelection {
  const next = { ...selection };
  if (!options.programmes.some((row) => row.id === next.programmeId)) next.programmeId = "";
  let choices = assessmentScopeChoices(options, next);
  if (!choices.batches.some((row) => row.id === next.batchId)) next.batchId = "";
  if (!choices.semesters.some((row) => row.id === next.semesterId)) next.semesterId = "";
  choices = assessmentScopeChoices(options, next);
  if (!choices.sections.some((row) => row.id === next.sectionId)) next.sectionId = "";
  if (!choices.subjects.some((row) => row.id === next.subjectId)) next.subjectId = "";
  return next;
}

/** Filter variant: an empty parent means "All", so children are only narrowed by chosen parents. */
export function assessmentFilterChoices(
  options: AssessmentScopeOptions,
  selection: AssessmentScopeSelection,
) {
  const { programmeId, batchId, semesterId } = selection;
  const batchProgramme = new Map(options.batches.map((row) => [row.id, row.programmeId]));
  return {
    programmes: options.programmes,
    batches: options.batches.filter((row) => !programmeId || row.programmeId === programmeId),
    semesters: options.semesters.filter((row) => !programmeId || row.programmeId === programmeId),
    sections: options.sections.filter(
      (row) =>
        (!programmeId || batchProgramme.get(row.batchId) === programmeId) &&
        (!batchId || row.batchId === batchId) &&
        (!semesterId || row.semesterId === semesterId),
    ),
    subjects: options.subjects.filter(
      (row) =>
        (!programmeId || row.programmeId === programmeId) &&
        (!semesterId || row.semesterId === null || row.semesterId === semesterId),
    ),
  };
}

export function changeAssessmentFilterScope(
  options: AssessmentScopeOptions,
  selection: AssessmentScopeSelection,
  field: keyof AssessmentScopeSelection,
  value: string,
): AssessmentScopeSelection {
  const next = { ...selection, [field]: value };
  let choices = assessmentFilterChoices(options, next);
  if (next.batchId && !choices.batches.some((row) => row.id === next.batchId)) next.batchId = "";
  if (next.semesterId && !choices.semesters.some((row) => row.id === next.semesterId)) {
    next.semesterId = "";
  }
  choices = assessmentFilterChoices(options, next);
  if (next.sectionId && !choices.sections.some((row) => row.id === next.sectionId)) next.sectionId = "";
  if (next.subjectId && !choices.subjects.some((row) => row.id === next.subjectId)) next.subjectId = "";
  return next;
}

export function changeAssessmentScope(
  options: AssessmentScopeOptions,
  selection: AssessmentScopeSelection,
  field: keyof AssessmentScopeSelection,
  value: string,
) {
  return reconcileAssessmentScope(options, { ...selection, [field]: value });
}

export function combineAssessmentDateTime(date: string, time: string) {
  const d = date.trim();
  const t = time.trim();
  if (!d && !t) return "";
  return `${d}T${t}`;
}

export function splitAssessmentCivilDateTime(civil: string | null | undefined) {
  const value = civil?.trim() ?? "";
  if (!value) return { date: "", time: "" };
  const [date = "", time = ""] = value.split("T");
  return { date, time: time.slice(0, 5) };
}

/** Stored instants are shown and edited as institution-local wall-clock values. */
export function assessmentInstantToFormParts(iso: string | null, timeZone: string | null) {
  if (!iso || !timeZone) return { date: "", time: "" };
  try {
    return splitAssessmentCivilDateTime(utcIsoToCivilDateTime(iso, timeZone));
  } catch {
    return { date: "", time: "" };
  }
}

export type AssessmentScheduleValues = {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
};

export type AssessmentFormValues = AssessmentScopeSelection &
  AssessmentScheduleValues & {
    title: string;
    assessmentType: AcademicAssessmentType | "";
    maximumMarks: string;
    instructions: string;
  };

export type AssessmentFormField = keyof AssessmentFormValues;
/** "scope" is the single error slot used when scope comes from one Faculty assignment. */
export type AssessmentFormErrors = Partial<Record<AssessmentFormField | "form" | "scope", string>>;

export const EMPTY_ASSESSMENT_FORM: AssessmentFormValues = {
  ...EMPTY_ASSESSMENT_SCOPE,
  title: "",
  assessmentType: "",
  startDate: "",
  startTime: "",
  endDate: "",
  endTime: "",
  maximumMarks: "",
  instructions: "",
};

const SCHEMA_FIELD_TO_FORM: Record<string, AssessmentFormField | "form"> = {
  programmeId: "programmeId",
  batchId: "batchId",
  semesterId: "semesterId",
  sectionId: "sectionId",
  subjectId: "subjectId",
  title: "title",
  assessmentType: "assessmentType",
  startsAt: "startDate",
  endsAt: "endDate",
  maximumMarks: "maximumMarks",
  instructions: "instructions",
  id: "form",
};

const SCOPE_REQUIRED: Record<keyof AssessmentScopeSelection, string> = {
  programmeId: "Select a programme.",
  batchId: "Select a batch.",
  semesterId: "Select a semester.",
  sectionId: "Select a section.",
  subjectId: "Select a subject.",
};

function scheduleCompletenessErrors(values: AssessmentScheduleValues): AssessmentFormErrors {
  const errors: AssessmentFormErrors = {};
  if (!values.startDate.trim()) errors.startDate = "Start date is required.";
  if (!values.startTime.trim()) errors.startTime = "Start time is required.";
  const hasEndDate = values.endDate.trim() !== "";
  const hasEndTime = values.endTime.trim() !== "";
  if (hasEndDate && !hasEndTime) errors.endTime = "Enter an end time or clear the end date.";
  if (hasEndTime && !hasEndDate) errors.endDate = "Enter an end date or clear the end time.";
  return errors;
}

function mapSchemaErrors(fieldErrors: Record<string, string>): AssessmentFormErrors {
  const errors: AssessmentFormErrors = {};
  for (const [key, message] of Object.entries(fieldErrors)) {
    const field = SCHEMA_FIELD_TO_FORM[key] ?? "form";
    if (!errors[field]) errors[field] = message;
  }
  return errors;
}

export type AssessmentFormResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: AssessmentFormErrors };

/** Completeness errors win over schema messages for the same field. */
function settle<T>(
  parsed: { success: true; data: T } | { success: false; error: z.ZodError },
  errors: AssessmentFormErrors,
): AssessmentFormResult<T> {
  if (parsed.success && Object.keys(errors).length === 0) {
    return { ok: true, data: parsed.data };
  }
  const schemaErrors = parsed.success ? {} : mapSchemaErrors(zodFieldErrors(parsed.error));
  return { ok: false, errors: { ...schemaErrors, ...errors } };
}

function scheduleFields(values: AssessmentScheduleValues) {
  return {
    startsAt: combineAssessmentDateTime(values.startDate, values.startTime),
    endsAt: combineAssessmentDateTime(values.endDate, values.endTime) || null,
  };
}

export function validateCreateAssessmentForm(
  values: AssessmentFormValues,
): AssessmentFormResult<CreateAcademicAssessmentInput> {
  const errors: AssessmentFormErrors = {};
  for (const field of Object.keys(SCOPE_REQUIRED) as Array<keyof AssessmentScopeSelection>) {
    if (!values[field]) errors[field] = SCOPE_REQUIRED[field];
  }
  Object.assign(errors, scheduleCompletenessErrors(values));
  const parsed = createAcademicAssessmentSchema.safeParse({
    programmeId: values.programmeId,
    batchId: values.batchId,
    semesterId: values.semesterId,
    sectionId: values.sectionId,
    subjectId: values.subjectId,
    title: values.title,
    assessmentType: values.assessmentType,
    ...scheduleFields(values),
    maximumMarks: values.maximumMarks,
    instructions: values.instructions,
  });
  return settle(parsed, errors);
}

/** Draft edits carry no scope fields; the academic scope is fixed at creation. */
export function validateDraftAssessmentForm(
  id: string,
  values: Omit<AssessmentFormValues, keyof AssessmentScopeSelection>,
): AssessmentFormResult<UpdateDraftAcademicAssessmentInput> {
  const errors = scheduleCompletenessErrors(values);
  const parsed = updateDraftAcademicAssessmentSchema.safeParse({
    id,
    title: values.title,
    assessmentType: values.assessmentType,
    ...scheduleFields(values),
    maximumMarks: values.maximumMarks,
    instructions: values.instructions,
  });
  return settle(parsed, errors);
}

export function validateRescheduleForm(
  id: string,
  values: AssessmentScheduleValues,
): AssessmentFormResult<RescheduleAcademicAssessmentInput> {
  const errors = scheduleCompletenessErrors(values);
  return settle(
    rescheduleAcademicAssessmentSchema.safeParse({ id, ...scheduleFields(values) }),
    errors,
  );
}

export function validateCancelAssessmentForm(
  id: string,
  cancellationReason: string,
): { ok: true; data: CancelAcademicAssessmentInput } | { ok: false; error: string } {
  if (!cancellationReason.trim()) {
    return { ok: false, error: "A cancellation reason is required." };
  }
  const parsed = cancelAcademicAssessmentSchema.safeParse({ id, cancellationReason });
  if (!parsed.success) {
    const fieldErrors = zodFieldErrors(parsed.error);
    return { ok: false, error: fieldErrors.cancellationReason ?? fieldErrors.id ?? "Enter a valid reason." };
  }
  return { ok: true, data: parsed.data };
}
