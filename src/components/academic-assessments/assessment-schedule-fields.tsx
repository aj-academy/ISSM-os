import {
  AssessmentField,
  assessmentFieldA11y,
  assessmentInputClass,
} from "@/components/academic-assessments/assessment-field";
import type {
  AssessmentFormErrors,
  AssessmentScheduleValues,
} from "@/lib/academic/assessment-form";

export function AssessmentScheduleFields({
  idPrefix,
  values,
  errors,
  onChange,
  disabled = false,
  labelPrefix = "",
  timeZoneLabel,
}: {
  idPrefix: string;
  values: AssessmentScheduleValues;
  errors: AssessmentFormErrors;
  onChange: (field: keyof AssessmentScheduleValues, value: string) => void;
  disabled?: boolean;
  /** e.g. "New" for rescheduling. */
  labelPrefix?: string;
  timeZoneLabel?: string | null;
}) {
  const label = (text: string) => (labelPrefix ? `${labelPrefix} ${text}` : text);
  const id = (field: keyof AssessmentScheduleValues) => `${idPrefix}-${field}`;
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-[13px] font-semibold text-[var(--issm-ink)]">Schedule</legend>
      {timeZoneLabel ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          Times are in the institution timezone ({timeZoneLabel}).
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <AssessmentField id={id("startDate")} label={label("Start Date")} required error={errors.startDate}>
          <input
            type="date"
            required
            aria-required
            value={values.startDate}
            onChange={(event) => onChange("startDate", event.target.value)}
            className={assessmentInputClass}
            {...assessmentFieldA11y(id("startDate"), errors.startDate)}
          />
        </AssessmentField>
        <AssessmentField id={id("startTime")} label={label("Start Time")} required error={errors.startTime}>
          <input
            type="time"
            required
            aria-required
            value={values.startTime}
            onChange={(event) => onChange("startTime", event.target.value)}
            className={assessmentInputClass}
            {...assessmentFieldA11y(id("startTime"), errors.startTime)}
          />
        </AssessmentField>
        <AssessmentField id={id("endDate")} label={label("End Date")} error={errors.endDate}>
          <input
            type="date"
            value={values.endDate}
            onChange={(event) => onChange("endDate", event.target.value)}
            className={assessmentInputClass}
            {...assessmentFieldA11y(id("endDate"), errors.endDate)}
          />
        </AssessmentField>
        <AssessmentField id={id("endTime")} label={label("End Time")} error={errors.endTime}>
          <input
            type="time"
            value={values.endTime}
            onChange={(event) => onChange("endTime", event.target.value)}
            className={assessmentInputClass}
            {...assessmentFieldA11y(id("endTime"), errors.endTime)}
          />
        </AssessmentField>
      </div>
    </fieldset>
  );
}
