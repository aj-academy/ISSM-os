"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import {
  AssessmentField,
  assessmentFieldA11y,
  assessmentInputClass,
} from "@/components/academic-assessments/assessment-field";
import { AssessmentScheduleFields } from "@/components/academic-assessments/assessment-schedule-fields";
import {
  AssessmentScopeFields,
  AssessmentScopeSummary,
  FacultyAssignmentScopeField,
} from "@/components/academic-assessments/assessment-scope-fields";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { Button } from "@/components/ui/button";
import {
  CreateAssessmentQuestionSection,
  emptyCreateQuestionDraft,
} from "@/components/academic-assessments/create-assessment-questions";
import {
  facultyAssignmentScope,
  findFacultyAssignmentForScope,
  validateFacultyCreateAssessmentForm,
  validateFacultyDraftAssessmentForm,
  type FacultyAssessmentAssignment,
} from "@/lib/academic/assessment-faculty";
import {
  assessmentInstantToFormParts,
  changeAssessmentScope,
  EMPTY_ASSESSMENT_FORM,
  EMPTY_ASSESSMENT_SCOPE,
  EMPTY_ASSESSMENT_SCOPE_OPTIONS,
  validateCreateAssessmentForm,
  validateDraftAssessmentForm,
  type AssessmentFormErrors,
  type AssessmentFormValues,
  type AssessmentScheduleValues,
  type AssessmentScopeOptions,
  type AssessmentScopeSelection,
} from "@/lib/academic/assessment-form";
import type {
  AssessmentFormSubmitHandler,
  AssessmentMutationResult,
} from "@/lib/academic/assessment-service-contract";
import {
  assessmentActionHref,
  assessmentBuildHref,
  formatAssessmentMaximumMarks,
  type AssessmentDetail,
} from "@/lib/academic/assessment-ui";
import { ACADEMIC_ASSESSMENT_MAX_MARKS_LIMIT } from "@/lib/validation/academic-assessments";
import {
  questionsReadyToSave,
} from "@/lib/academic/assessment-questions";
import {
  validateCreateQuestionDraft,
  type CreateQuestionDraft,
} from "@/lib/academic/assessment-question-import";
import {
  scheduleAcademicAssessmentAction,
  scheduleFacultyAssessmentAction,
} from "@/server/actions/academic-assessments";
import {
  saveAcademicAssessmentDeliveryAction,
  saveAcademicAssessmentQuestionsAction,
} from "@/server/actions/academic-assessment-questions";
import {
  ACADEMIC_ASSESSMENT_TYPE_LABELS,
  ACADEMIC_ASSESSMENT_TYPES,
  type AcademicAssessmentType,
} from "@/types/academic-assessments";

type SubmitIntent = "draft" | "schedule";

const MAXIMUM_MARKS_HINT = `Greater than 0, up to ${ACADEMIC_ASSESSMENT_MAX_MARKS_LIMIT}, at most 2 decimal places.`;

export type AcademicAssessmentFormProps = {
  basePath: string;
  cancelHref: string;
  timeZone: string | null;
  /** Omitted until persistence is wired; submit stays disabled while absent. */
  onSubmit?: AssessmentFormSubmitHandler;
  /**
   * Faculty mode: scope is chosen from these assignments only, and the start
   * date must fall inside the chosen (or, on edit, the matching) assignment.
   */
  facultyAssignments?: readonly FacultyAssessmentAssignment[];
} & (
  | { mode: "create"; scopeOptions?: AssessmentScopeOptions; assessment?: undefined }
  | { mode: "edit"; assessment: AssessmentDetail; scopeOptions?: undefined }
);

function initialValues(props: AcademicAssessmentFormProps): AssessmentFormValues {
  if (props.mode === "create") {
    const only = props.facultyAssignments?.length === 1 ? props.facultyAssignments[0] : null;
    return only ? { ...EMPTY_ASSESSMENT_FORM, ...facultyAssignmentScope(only) } : EMPTY_ASSESSMENT_FORM;
  }
  const { assessment, timeZone } = props;
  const start = assessmentInstantToFormParts(assessment.startsAt, timeZone);
  const end = assessmentInstantToFormParts(assessment.endsAt, timeZone);
  return {
    programmeId: assessment.programmeId,
    batchId: assessment.batchId,
    semesterId: assessment.semesterId,
    sectionId: assessment.sectionId,
    subjectId: assessment.subjectId,
    title: assessment.title,
    assessmentType: assessment.assessmentType,
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    maximumMarks: formatAssessmentMaximumMarks(assessment.maximumMarks),
    instructions: assessment.instructions ?? "",
  };
}

export function AcademicAssessmentForm(props: AcademicAssessmentFormProps) {
  const { mode, basePath, cancelHref, timeZone, onSubmit, facultyAssignments } = props;
  const router = useRouter();
  const toast = useAcademicToast();
  const { confirm } = useIssmConfirm();
  const idPrefix = useId();
  const [values, setValues] = useState<AssessmentFormValues>(() => initialValues(props));
  const [questionDraft, setQuestionDraft] = useState<CreateQuestionDraft>(() => emptyCreateQuestionDraft());
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [errors, setErrors] = useState<AssessmentFormErrors>({});
  const [pending, startTransition] = useTransition();
  const wired = typeof onSubmit === "function";
  const scopeOptions = props.scopeOptions ?? EMPTY_ASSESSMENT_SCOPE_OPTIONS;
  const facultyAssignment = facultyAssignments
    ? findFacultyAssignmentForScope(facultyAssignments, values)
    : null;

  function setField<K extends keyof AssessmentFormValues>(field: K, value: AssessmentFormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function setScope(field: keyof AssessmentScopeSelection, value: string) {
    setValues((current) => ({ ...current, ...changeAssessmentScope(scopeOptions, current, field, value) }));
  }

  function selectFacultyAssignment(assignmentId: string) {
    const assignment = facultyAssignments?.find((row) => row.id === assignmentId);
    setValues((current) => ({
      ...current,
      ...(assignment ? facultyAssignmentScope(assignment) : EMPTY_ASSESSMENT_SCOPE),
    }));
  }

  function applyResult(result: AssessmentMutationResult, intent: SubmitIntent = "draft") {
    if (result.ok) {
      toast.success(
        intent === "schedule" ? "Assessment updated successfully." : "Changes saved successfully.",
      );
      if (mode === "create" && intent === "draft") {
        router.push(assessmentBuildHref(basePath, result.id));
      } else {
        router.push(assessmentActionHref(basePath, result.id, "VIEW"));
      }
      router.refresh();
      return;
    }
    const message = academicFeedbackMessage(
      result.message,
      "Unable to save changes. Please try again.",
    );
    setErrors({ ...(result.fieldErrors ?? {}), form: message });
    toast.error(message);
  }

  async function attachQuestions(assessmentId: string, draft: CreateQuestionDraft) {
    const ready = questionsReadyToSave(draft.questions);
    if (ready.length > 0) {
      const formData = new FormData();
      formData.set("assessmentId", assessmentId);
      formData.set("questionsJson", JSON.stringify(ready));
      const saved = await saveAcademicAssessmentQuestionsAction(formData);
      if (!saved.ok) return saved.message;
    }
    if (draft.method === "google" && draft.googleFormUrl.trim()) {
      const saved = await saveAcademicAssessmentDeliveryAction({
        assessmentId,
        googleFormUrl: draft.googleFormUrl,
      });
      if (!saved.ok) return saved.message;
    }
    if (draft.method === "upload" && draft.pdfFileName) {
      const saved = await saveAcademicAssessmentDeliveryAction({
        assessmentId,
        pdfFileName: draft.pdfFileName,
      });
      if (!saved.ok) return saved.message;
    }
    return null;
  }

  async function submit(intent: SubmitIntent) {
    if (!onSubmit) return;
    if (mode === "create") {
      const questionError = validateCreateQuestionDraft(
        questionDraft,
        intent,
        Number(values.maximumMarks),
      );
      if (questionError) {
        setErrors({ form: questionError });
        return;
      }
      const validated = facultyAssignments
        ? validateFacultyCreateAssessmentForm(values, facultyAssignments)
        : validateCreateAssessmentForm(values);
      if (!validated.ok) {
        setErrors(validated.errors);
        return;
      }
      setErrors({});
      const accepted = await confirm({ action: intent === "schedule" ? "UPDATE" : "SAVE" });
      if (!accepted) return;
      startTransition(async () => {
        let assessmentId = createdId;
        if (!assessmentId) {
          const created = await onSubmit({
            mode: "create",
            input: { ...validated.data, scheduleOnCreate: false },
          });
          if (!created.ok) {
            const message = academicFeedbackMessage(
              created.message,
              "Unable to save changes. Please try again.",
            );
            setErrors({ ...(created.fieldErrors ?? {}), form: message });
            toast.error(message);
            return;
          }
          assessmentId = created.id;
          setCreatedId(created.id);
        }
        const attachError = await attachQuestions(assessmentId, questionDraft);
        if (attachError) {
          const message = `${attachError} The assessment draft exists, and the questions are still on this form.`;
          setErrors({ form: message });
          toast.warning(message);
          return;
        }
        if (intent === "schedule") {
          const scheduled = facultyAssignments
            ? await scheduleFacultyAssessmentAction({ id: assessmentId })
            : await scheduleAcademicAssessmentAction({ id: assessmentId });
          if (!scheduled.ok) {
            const message = `${scheduled.message} Questions stay on this form. The assessment was not scheduled.`;
            setErrors({
              ...(scheduled.fieldErrors ?? {}),
              form: message,
            });
            toast.warning(message);
            return;
          }
        }
        applyResult({ ok: true, id: assessmentId }, intent);
      });
      return;
    }
    const validated = facultyAssignments
      ? validateFacultyDraftAssessmentForm(props.assessment.id, values, facultyAssignment)
      : validateDraftAssessmentForm(props.assessment.id, values);
    if (!validated.ok) {
      setErrors(validated.errors);
      return;
    }
    setErrors({});
    const accepted = await confirm({ action: "UPDATE" });
    if (!accepted) return;
    startTransition(async () => {
      applyResult(await onSubmit({ mode: "edit", input: validated.data }));
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    submit(submitter?.value === "schedule" ? "schedule" : "draft");
  }

  const fieldId = (field: keyof AssessmentFormValues) => `${idPrefix}-${field}`;
  const submitDisabled = !wired || pending;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      data-wiring-state={wired ? "wired" : "unwired"}
      data-form-mode={mode}
      aria-describedby={errors.form ? `${idPrefix}-form-error` : undefined}
      className="space-y-4 rounded-md border border-[var(--issm-line)] bg-white p-4"
    >
      {errors.form ? (
        <p id={`${idPrefix}-form-error`} role="alert" className="text-[13px] text-destructive">
          {errors.form}
        </p>
      ) : null}

      {mode === "create" && facultyAssignments ? (
        <FacultyAssignmentScopeField
          idPrefix={idPrefix}
          assignments={facultyAssignments}
          selectedId={facultyAssignment?.id ?? ""}
          error={errors.scope}
          onChange={selectFacultyAssignment}
          disabled={pending}
        />
      ) : mode === "create" ? (
        <AssessmentScopeFields
          idPrefix={idPrefix}
          options={scopeOptions}
          selection={values}
          errors={errors}
          onChange={setScope}
          disabled={pending}
        />
      ) : (
        <AssessmentScopeSummary scope={props.assessment} />
      )}

      <fieldset className="space-y-2" disabled={pending}>
        <legend className="text-[13px] font-semibold text-[var(--issm-ink)]">Details</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <AssessmentField
            id={fieldId("title")}
            label="Title"
            required
            error={errors.title}
            className="sm:col-span-2"
          >
            <input
              type="text"
              name="title"
              required
              aria-required
              maxLength={160}
              value={values.title}
              onChange={(event) => setField("title", event.target.value)}
              className={assessmentInputClass}
              {...assessmentFieldA11y(fieldId("title"), errors.title)}
            />
          </AssessmentField>
          <AssessmentField
            id={fieldId("assessmentType")}
            label="Assessment Type"
            required
            error={errors.assessmentType}
          >
            <select
              name="assessmentType"
              required
              aria-required
              value={values.assessmentType}
              onChange={(event) =>
                setField("assessmentType", event.target.value as AcademicAssessmentType | "")
              }
              className={assessmentInputClass}
              {...assessmentFieldA11y(fieldId("assessmentType"), errors.assessmentType)}
            >
              <option value="">Select type</option>
              {ACADEMIC_ASSESSMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {ACADEMIC_ASSESSMENT_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </AssessmentField>
          <AssessmentField
            id={fieldId("maximumMarks")}
            label="Maximum Marks"
            required
            error={errors.maximumMarks}
            hint={MAXIMUM_MARKS_HINT}
          >
            <input
              type="number"
              name="maximumMarks"
              inputMode="decimal"
              min="0.01"
              max={ACADEMIC_ASSESSMENT_MAX_MARKS_LIMIT}
              step="0.01"
              required
              aria-required
              value={values.maximumMarks}
              onChange={(event) => setField("maximumMarks", event.target.value)}
              className={assessmentInputClass}
              {...assessmentFieldA11y(fieldId("maximumMarks"), errors.maximumMarks, MAXIMUM_MARKS_HINT)}
            />
          </AssessmentField>
        </div>
      </fieldset>

      <AssessmentScheduleFields
        idPrefix={idPrefix}
        values={values}
        errors={errors}
        disabled={pending}
        timeZoneLabel={timeZone}
        onChange={(field: keyof AssessmentScheduleValues, value) => setField(field, value)}
      />

      <AssessmentField id={fieldId("instructions")} label="Instructions" error={errors.instructions}>
        <textarea
          name="instructions"
          rows={4}
          maxLength={4000}
          value={values.instructions}
          onChange={(event) => setField("instructions", event.target.value)}
          disabled={pending}
          className="block w-full rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px] text-[var(--issm-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive"
          {...assessmentFieldA11y(fieldId("instructions"), errors.instructions)}
        />
      </AssessmentField>

      {mode === "create" ? (
        <CreateAssessmentQuestionSection
          disabled={pending}
          maximumMarks={values.maximumMarks}
          value={questionDraft}
          onChange={setQuestionDraft}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--issm-line)] pt-3">
        <Button asChild size="compact" variant="ghost">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
        <Button
          type="submit"
          name="intent"
          value="draft"
          size="compact"
          variant={mode === "create" ? "outline" : "default"}
          disabled={submitDisabled}
          aria-disabled={submitDisabled}
        >
          Save Draft
        </Button>
        {mode === "create" ? (
          <Button
            type="submit"
            name="intent"
            value="schedule"
            size="compact"
            disabled={submitDisabled}
            aria-disabled={submitDisabled}
          >
            Save &amp; Schedule
          </Button>
        ) : null}
      </div>
    </form>
  );
}
