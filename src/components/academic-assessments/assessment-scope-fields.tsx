import {
  AssessmentField,
  assessmentFieldA11y,
  assessmentInputClass,
} from "@/components/academic-assessments/assessment-field";
import {
  assessmentScopeChoices,
  type AssessmentFormErrors,
  type AssessmentScopeOptions,
  type AssessmentScopeSelection,
} from "@/lib/academic/assessment-form";
import {
  facultyAssignmentLabel,
  facultyAssignmentWindowLabel,
  type FacultyAssessmentAssignment,
} from "@/lib/academic/assessment-faculty";

const SCOPE_FIELDS: Array<{
  field: keyof AssessmentScopeSelection;
  label: string;
  choices: "programmes" | "batches" | "semesters" | "sections" | "subjects";
  waitingFor: string;
}> = [
  { field: "programmeId", label: "Programme", choices: "programmes", waitingFor: "" },
  { field: "batchId", label: "Batch", choices: "batches", waitingFor: "Select a programme first" },
  { field: "semesterId", label: "Semester", choices: "semesters", waitingFor: "Select a programme first" },
  {
    field: "sectionId",
    label: "Section",
    choices: "sections",
    waitingFor: "Select a batch and semester first",
  },
  {
    field: "subjectId",
    label: "Subject",
    choices: "subjects",
    waitingFor: "Select a programme and semester first",
  },
];

/** Scope pickers for creation. Each list only offers children valid for the selected parents. */
export function AssessmentScopeFields({
  idPrefix,
  options,
  selection,
  errors,
  onChange,
  disabled = false,
}: {
  idPrefix: string;
  options: AssessmentScopeOptions;
  selection: AssessmentScopeSelection;
  errors: AssessmentFormErrors;
  onChange: (field: keyof AssessmentScopeSelection, value: string) => void;
  disabled?: boolean;
}) {
  const choices = assessmentScopeChoices(options, selection);
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-[13px] font-semibold text-[var(--issm-ink)]">Academic scope</legend>
      <p className="text-[12px] text-[var(--issm-muted)]">
        One assessment covers one subject in one section. The scope cannot be changed after the
        assessment is created.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {SCOPE_FIELDS.map(({ field, label, choices: key, waitingFor }) => {
          const id = `${idPrefix}-${field}`;
          const rows = choices[key];
          const empty = rows.length === 0;
          const placeholder = empty && waitingFor && !parentReady(field, selection)
            ? waitingFor
            : empty
              ? `No ${key} available`
              : `Select ${label.toLowerCase()}`;
          return (
            <AssessmentField key={field} id={id} label={label} required error={errors[field]}>
              <select
                name={field}
                required
                aria-required
                value={selection[field]}
                disabled={disabled || empty}
                onChange={(event) => onChange(field, event.target.value)}
                className={assessmentInputClass}
                {...assessmentFieldA11y(id, errors[field])}
              >
                <option value="">{placeholder}</option>
                {rows.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </AssessmentField>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Faculty scope comes only from one of their own teaching assignments. */
export function FacultyAssignmentScopeField({
  idPrefix,
  assignments,
  selectedId,
  error,
  onChange,
  disabled = false,
}: {
  idPrefix: string;
  assignments: readonly FacultyAssessmentAssignment[];
  selectedId: string;
  error?: string;
  onChange: (assignmentId: string) => void;
  disabled?: boolean;
}) {
  const id = `${idPrefix}-facultyAssignment`;
  const selected = assignments.find((assignment) => assignment.id === selectedId) ?? null;
  const hint = selected
    ? `This assignment is valid ${facultyAssignmentWindowLabel(selected)}. The start date must fall in that period.`
    : "Only your current teaching assignments are listed.";
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-[13px] font-semibold text-[var(--issm-ink)]">Academic scope</legend>
      <p className="text-[12px] text-[var(--issm-muted)]">
        One assessment covers one subject in one section. The scope cannot be changed after the
        assessment is created.
      </p>
      <AssessmentField id={id} label="Assigned Academic Scope" required error={error} hint={hint}>
        <select
          name="facultyAssignment"
          required
          aria-required
          value={selectedId}
          disabled={disabled || assignments.length === 0}
          onChange={(event) => onChange(event.target.value)}
          className={assessmentInputClass}
          {...assessmentFieldA11y(id, error, hint)}
        >
          <option value="">
            {assignments.length === 0 ? "No current teaching assignments" : "Select subject and class"}
          </option>
          {assignments.map((assignment) => (
            <option key={assignment.id} value={assignment.id}>
              {facultyAssignmentLabel(assignment)}
            </option>
          ))}
        </select>
      </AssessmentField>
    </fieldset>
  );
}

function parentReady(field: keyof AssessmentScopeSelection, selection: AssessmentScopeSelection) {
  switch (field) {
    case "batchId":
    case "semesterId":
      return selection.programmeId !== "";
    case "sectionId":
      return selection.batchId !== "" && selection.semesterId !== "";
    case "subjectId":
      return selection.programmeId !== "" && selection.semesterId !== "";
    default:
      return true;
  }
}

/** Read-only scope for draft edits; there are deliberately no inputs here. */
export function AssessmentScopeSummary({
  scope,
}: {
  scope: {
    programmeLabel: string;
    batchLabel: string;
    semesterLabel: string;
    sectionLabel: string;
    subjectLabel: string;
  };
}) {
  const rows: Array<[string, string]> = [
    ["Programme", scope.programmeLabel],
    ["Batch", scope.batchLabel],
    ["Semester", scope.semesterLabel],
    ["Section", scope.sectionLabel],
    ["Subject", scope.subjectLabel],
  ];
  return (
    <section aria-labelledby="assessment-scope-locked" className="space-y-2" data-scope-locked="true">
      <h3 id="assessment-scope-locked" className="text-[13px] font-semibold text-[var(--issm-ink)]">
        Academic scope
      </h3>
      <p className="text-[12px] text-[var(--issm-muted)]">
        The academic scope is fixed after creation and cannot be edited.
      </p>
      <dl className="grid gap-2 rounded-md border border-[var(--issm-line)] bg-[#f9fafc] p-3 sm:grid-cols-2 lg:grid-cols-5">
        {rows.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[12px] text-[var(--issm-muted)]">{label}</dt>
            <dd className="truncate text-[13px] font-medium text-[var(--issm-ink)]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
