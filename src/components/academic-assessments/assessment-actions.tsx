"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import {
  AssessmentField,
  assessmentFieldA11y,
} from "@/components/academic-assessments/assessment-field";
import { AssessmentScheduleFields } from "@/components/academic-assessments/assessment-schedule-fields";
import { Button } from "@/components/ui/button";
import {
  facultyAssignmentDateError,
  validateFacultyRescheduleForm,
  type FacultyAssessmentAssignment,
} from "@/lib/academic/assessment-faculty";
import {
  assessmentInstantToFormParts,
  validateCancelAssessmentForm,
  validateRescheduleForm,
  type AssessmentFormErrors,
  type AssessmentFormResult,
  type AssessmentScheduleValues,
} from "@/lib/academic/assessment-form";
import type {
  AssessmentActionHandlers,
  AssessmentMutationResult,
} from "@/lib/academic/assessment-service-contract";
import {
  ASSESSMENT_ACTION_LABELS,
  assessmentActionHref,
  availableAssessmentMutations,
  type AssessmentDetail,
  type AssessmentDialogAction,
  type AssessmentWorkspaceRole,
} from "@/lib/academic/assessment-ui";
import { marksBasePathForRole } from "@/lib/academic/marks-ui";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import type { RescheduleAcademicAssessmentInput } from "@/lib/validation/academic-assessments";

type ActionTarget = Pick<
  AssessmentDetail,
  "id" | "title" | "status" | "startsAt" | "endsAt" | "studentVisibleAt"
>;

const READ_ONLY_MESSAGE = {
  COMPLETED: "This assessment is completed. Its definition is read-only.",
  CANCELLED: "This assessment is cancelled and read-only.",
} as const;

export function AssessmentActions({
  assessment,
  role,
  basePath,
  timeZone,
  handlers = {},
  initialDialog = null,
  facultyAssignment = null,
  suppressUrlSync = false,
}: {
  assessment: ActionTarget;
  role: AssessmentWorkspaceRole;
  basePath: string;
  timeZone: string | null;
  /** Omitted handlers keep the matching confirm button disabled. */
  handlers?: AssessmentActionHandlers;
  initialDialog?: AssessmentDialogAction | null;
  /** FACULTY only: the assignment covering this assessment; date checks run against it. */
  facultyAssignment?: FacultyAssessmentAssignment | null;
  /** When true, close/complete do not rewrite the URL (list Action modals). */
  suppressUrlSync?: boolean;
}) {
  const router = useRouter();
  const mutations = availableAssessmentMutations(assessment.status, role);
  const faculty = role === "FACULTY";
  const scheduleBlocked = faculty
    ? facultyAssignmentDateError(
        facultyAssignment,
        assessmentInstantToFormParts(assessment.startsAt, timeZone).date,
      )
    : null;
  const validateReschedule = (id: string, values: AssessmentScheduleValues) =>
    faculty
      ? validateFacultyRescheduleForm(id, values, facultyAssignment)
      : validateRescheduleForm(id, values);
  const [open, setOpen] = useState<AssessmentDialogAction | null>(
    initialDialog && mutations.includes(initialDialog) ? initialDialog : null,
  );
  const detailHref = assessmentActionHref(basePath, assessment.id, "VIEW");

  function close() {
    setOpen(null);
    if (initialDialog && !suppressUrlSync) {
      router.replace(detailHref, { scroll: false });
    }
  }

  function completed() {
    setOpen(null);
    if (!suppressUrlSync) {
      router.replace(detailHref, { scroll: false });
    }
    router.refresh();
  }

  if (mutations.length === 0) {
    const message =
      assessment.status === "COMPLETED" || assessment.status === "CANCELLED"
        ? READ_ONLY_MESSAGE[assessment.status]
        : "No actions are available for this assessment.";
    return (
      <div
        data-read-only="true"
        className="rounded-md border border-[var(--issm-line)] bg-[#f9fafc] px-3 py-2 text-[13px] text-[var(--issm-muted)]"
      >
        {message}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Assessment actions"
      className="flex flex-wrap items-center gap-2"
    >
      {mutations.map((action) =>
        action === "UPDATE_DRAFT" ? (
          <Button key={action} asChild size="compact" variant="outline">
            <Link href={assessmentActionHref(basePath, assessment.id, action)} data-action={action}>
              {ASSESSMENT_ACTION_LABELS[action]}
            </Link>
          </Button>
        ) : (
          <Button
            key={action}
            type="button"
            size="compact"
            variant={action === "CANCEL" ? "outline" : "default"}
            className={action === "CANCEL" ? "text-destructive hover:text-destructive" : undefined}
            aria-haspopup="dialog"
            data-action={action}
            onClick={() => setOpen(action)}
          >
            {ASSESSMENT_ACTION_LABELS[action]}
          </Button>
        ),
      )}

      {open === "SCHEDULE" ? (
        <ConfirmDialog
          title="Schedule assessment"
          description={assessment.title}
          confirmLabel="Schedule Assessment"
          handler={handlers.schedule && (() => handlers.schedule!({ id: assessment.id }))}
          blockedReason={scheduleBlocked}
          onClose={close}
          onDone={completed}
        >
          <p className="text-[13px] text-[var(--issm-ink)]">
            Once scheduled, students in this section can see the assessment. Its title, type and
            maximum marks can no longer be edited; the schedule can still be changed with
            Reschedule.
          </p>
        </ConfirmDialog>
      ) : null}

      {open === "COMPLETE" ? (
        <ConfirmDialog
          title="Complete assessment"
          description={assessment.title}
          confirmLabel="Mark as Completed"
          handler={handlers.complete && (() => handlers.complete!({ id: assessment.id }))}
          onClose={close}
          onDone={completed}
        >
          <div className="space-y-2 text-[13px] text-[var(--issm-ink)]">
            <p>
              After completion the assessment definition becomes read-only. It can no longer be
              edited, rescheduled or cancelled.
            </p>
            <p className="text-[var(--issm-muted)]">
              Next step: enter marks for this assessment in Marks.
            </p>
            <Button asChild size="compact" variant="outline">
              <Link href={`${marksBasePathForRole(role)}/${assessment.id}`}>Open marks entry</Link>
            </Button>
          </div>
        </ConfirmDialog>
      ) : null}

      {open === "RESCHEDULE" ? (
        <RescheduleDialog
          assessment={assessment}
          timeZone={timeZone}
          handler={handlers.reschedule}
          validate={validateReschedule}
          onClose={close}
          onDone={completed}
        />
      ) : null}

      {open === "CANCEL" ? (
        <CancelDialog
          assessment={assessment}
          handler={handlers.cancel}
          onClose={close}
          onDone={completed}
        />
      ) : null}
    </div>
  );
}

function useMutationRunner(onDone: () => void, successMessage = "Assessment updated successfully.") {
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run(execute: () => Promise<AssessmentMutationResult>) {
    setError(null);
    startTransition(async () => {
      const result = await execute();
      if (result.ok) {
        toast.success(successMessage);
        onDone();
      } else {
        const message = academicFeedbackMessage(
          result.message,
          "Unable to complete this assessment action. Please try again.",
        );
        setError(message);
        toast.error(message);
      }
    });
  }
  return { pending, error, setError, run };
}

function DialogError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-[13px] text-destructive">
      {message}
    </p>
  ) : null;
}

function ConfirmDialog({
  title,
  description,
  confirmLabel,
  handler,
  blockedReason = null,
  onClose,
  onDone,
  children,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  handler: (() => Promise<AssessmentMutationResult>) | undefined;
  /** When set, the action cannot proceed and the reason is shown instead. */
  blockedReason?: string | null;
  onClose: () => void;
  onDone: () => void;
  children: ReactNode;
}) {
  const { pending, error, run } = useMutationRunner(onDone);
  const disabled = !handler || pending || blockedReason !== null;
  return (
    <AcademicDialog
      title={title}
      description={description}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            size="compact"
            disabled={disabled}
            aria-disabled={disabled}
            data-wiring-state={handler ? "wired" : "unwired"}
            onClick={() => handler && !blockedReason && run(handler)}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        <DialogError message={blockedReason ?? error} />
      </div>
    </AcademicDialog>
  );
}

function RescheduleDialog({
  assessment,
  timeZone,
  handler,
  validate,
  onClose,
  onDone,
}: {
  assessment: ActionTarget;
  timeZone: string | null;
  handler: AssessmentActionHandlers["reschedule"];
  validate: (
    id: string,
    values: AssessmentScheduleValues,
  ) => AssessmentFormResult<RescheduleAcademicAssessmentInput>;
  onClose: () => void;
  onDone: () => void;
}) {
  const formId = useId();
  const { confirm } = useIssmConfirm();
  const { pending, error, run } = useMutationRunner(onDone);
  const [values, setValues] = useState<AssessmentScheduleValues>(() => {
    const start = assessmentInstantToFormParts(assessment.startsAt, timeZone);
    const end = assessmentInstantToFormParts(assessment.endsAt, timeZone);
    return { startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time };
  });
  const [errors, setErrors] = useState<AssessmentFormErrors>({});
  const disabled = !handler || pending;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!handler) return;
    const validated = validate(assessment.id, values);
    if (!validated.ok) {
      setErrors(validated.errors);
      return;
    }
    setErrors({});
    void confirm({ action: "SAVE" }).then((accepted) => {
      if (!accepted) return;
      run(() => handler(validated.data));
    });
  }

  return (
    <AcademicDialog
      title="Reschedule assessment"
      description={assessment.title}
      size="md"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            type="submit"
            form={formId}
            size="compact"
            disabled={disabled}
            aria-disabled={disabled}
            data-wiring-state={handler ? "wired" : "unwired"}
          >
            Save New Schedule
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="space-y-3">
        <div className="rounded-md border border-[var(--issm-line)] bg-[#f9fafc] px-3 py-2 text-[13px]">
          <p className="text-[12px] text-[var(--issm-muted)]">Current schedule</p>
          <p className="font-medium text-[var(--issm-ink)]" data-current-schedule="true">
            {formatInstantInTimeZone(assessment.startsAt, timeZone)}
            {assessment.endsAt
              ? ` – ${formatInstantInTimeZone(assessment.endsAt, timeZone)}`
              : " (no end time)"}
          </p>
        </div>
        <AssessmentScheduleFields
          idPrefix={formId}
          labelPrefix="New"
          values={values}
          errors={errors}
          disabled={pending}
          timeZoneLabel={timeZone}
          onChange={(field, value) => setValues((current) => ({ ...current, [field]: value }))}
        />
        <DialogError message={errors.form ?? error} />
      </form>
    </AcademicDialog>
  );
}

function CancelDialog({
  assessment,
  handler,
  onClose,
  onDone,
}: {
  assessment: ActionTarget;
  handler: AssessmentActionHandlers["cancel"];
  onClose: () => void;
  onDone: () => void;
}) {
  const formId = useId();
  const reasonId = `${formId}-reason`;
  const { pending, error, run } = useMutationRunner(onDone);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>();
  const disabled = !handler || pending;
  const neverScheduled = assessment.studentVisibleAt === null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!handler) return;
    const validated = validateCancelAssessmentForm(assessment.id, reason);
    if (!validated.ok) {
      setReasonError(validated.error);
      return;
    }
    setReasonError(undefined);
    run(() => handler(validated.data));
  }

  return (
    <AcademicDialog
      title="Cancel assessment"
      description={assessment.title}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose}>
            Keep Assessment
          </Button>
          <Button
            type="submit"
            form={formId}
            size="compact"
            className="bg-destructive text-white hover:bg-destructive/90"
            disabled={disabled}
            aria-disabled={disabled}
            data-wiring-state={handler ? "wired" : "unwired"}
          >
            Cancel Assessment
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="space-y-3">
        <p className="text-[13px] text-[var(--issm-ink)]" data-student-visibility-note="true">
          {neverScheduled
            ? "This assessment was never scheduled, so it stays hidden from students."
            : "Students in this section will see this assessment as cancelled."}{" "}
          Cancelled assessments are kept for the record and cannot be reopened.
        </p>
        <AssessmentField id={reasonId} label="Cancellation reason" required error={reasonError}>
          <textarea
            name="cancellationReason"
            required
            aria-required
            rows={3}
            minLength={3}
            maxLength={1000}
            value={reason}
            disabled={pending}
            onChange={(event) => setReason(event.target.value)}
            className="block w-full rounded-md border border-[var(--issm-line)] bg-white px-2 py-1.5 text-[13px] text-[var(--issm-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive"
            {...assessmentFieldA11y(reasonId, reasonError)}
          />
        </AssessmentField>
        <DialogError message={error} />
      </form>
    </AcademicDialog>
  );
}
