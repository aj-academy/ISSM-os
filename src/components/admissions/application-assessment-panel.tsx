"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  cancelAssessmentAction,
  markAssessmentNoShowAction,
  recordAssessmentResultAction,
  scheduleAssessmentAction,
  type AdmissionsPhase5ActionResult,
} from "@/server/actions/admissions-phase5";
import {
  ADMISSION_ASSESSMENT_ATTEMPT_STATUS_LABELS,
  ADMISSION_ASSESSMENT_MODES,
  ADMISSION_ASSESSMENT_RESULT_LABELS,
  ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS,
  type AdmissionApplicationAssessmentPanel,
} from "@/types/admissions";

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ApplicationAssessmentPanel({
  applicationId,
  institutionId,
  panel,
  canSchedule,
  canEvaluate,
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationAssessmentPanel;
  canSchedule: boolean;
  canEvaluate: boolean;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshOnOk = async (
    action: (formData: FormData) => Promise<AdmissionsPhase5ActionResult>,
    formData: FormData,
  ) => {
    const result = await action(formData);
    if (result.ok) {
      setError(null);
      setMessage(result.message);
      router.refresh();
    } else {
      setMessage(null);
      setError(result.message);
    }
    return result;
  };

  const [scheduleResult, scheduleAction, schedulePending] = useActionState(
    async (_prev: AdmissionsPhase5ActionResult | null, formData: FormData) =>
      refreshOnOk(scheduleAssessmentAction, formData),
    null,
  );
  useActionResultToast(scheduleResult);

  return (
    <AdmissionsSectionCard
      title="Assessment"
      description={
          <>
            Eligibility:{" "}
          {panel.eligibilityStatus
            ? ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[panel.eligibilityStatus]
            : "Not reviewed"}
          {panel.canSchedule ? "" : " · scheduling locked until eligible"}
          </>
        }
    >
      <div className="space-y-4">
        <p className="rounded border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-950">
          Programme assessments below are recorded manually (schedule, no-show, enter result). To
          deliver an online timed test, use <strong>Send MET</strong> in the Online MET section above.
        </p>
        {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
        {error || (scheduleResult && !scheduleResult.ok) ? (
          <p className="text-sm text-red-700" role="alert">
            {error ?? scheduleResult?.message}
          </p>
        ) : null}

        {panel.mappings.length === 0 ? (
          <p className="text-sm text-[var(--issm-muted)]">
            No programme assessments are configured for this offering.
          </p>
        ) : null}

        {panel.mappings.map((mapping) => {
          const mappingAttempts = panel.attempts.filter(
            (attempt) => attempt.program_assessment_id === mapping.id,
          );
          const latest = mappingAttempts[0] ?? null;
          const used = mappingAttempts.filter(
            (attempt) => attempt.attempt_status !== "CANCELLED",
          ).length;
          const hasScheduled = mappingAttempts.some(
            (attempt) => attempt.attempt_status === "SCHEDULED",
          );

          return (
            <div
              key={mapping.id}
              className="space-y-3 rounded border border-[var(--issm-border)] p-4"
            >
              <div>
                <p className="font-semibold">
                  {mapping.assessment_name}{" "}
                  <span className="font-mono text-xs text-[var(--issm-muted)]">
                    {mapping.assessment_code}
                  </span>
                </p>
                <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                  {mapping.assessment_type} · {mapping.requirement_level} · max{" "}
                  {mapping.maximum_marks} · pass {mapping.pass_marks} · attempts {used} /{" "}
                  {mapping.maximum_attempts}
                </p>
                {latest ? (
                  <p className="mt-1 text-sm">
                    Latest: Attempt {latest.attempt_number} ·{" "}
                    {ADMISSION_ASSESSMENT_ATTEMPT_STATUS_LABELS[latest.attempt_status]} ·{" "}
                    {ADMISSION_ASSESSMENT_RESULT_LABELS[latest.result]}
                    {latest.score != null
                      ? ` — ${latest.score} / ${latest.maximum_marks}`
                      : ""}
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-[var(--issm-muted)]">No attempts yet.</p>
                )}
              </div>

              {canSchedule && panel.canSchedule && !hasScheduled && used < mapping.maximum_attempts ? (
                <form data-issm-confirm="save" action={scheduleAction} className="grid gap-2 md:grid-cols-2">
                  <input type="hidden" name="institutionId" value={institutionId} />
                  <input type="hidden" name="applicationId" value={applicationId} />
                  <input type="hidden" name="programAssessmentId" value={mapping.id} />
                  <label className="text-xs font-semibold uppercase">
                    Schedule at
                    <input
                      type="datetime-local"
                      name="scheduledAt"
                      required
                      className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-semibold uppercase">
                    Mode
                    <select
                      name="mode"
                      defaultValue="OFFLINE"
                      className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                    >
                      {ADMISSION_ASSESSMENT_MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {mode}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-semibold uppercase md:col-span-2">
                    Venue / link
                    <input
                      name="venueOrLink"
                      className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                    />
                  </label>
                  <div className="md:col-span-2">
                    <Button type="submit" disabled={schedulePending}>
                      {schedulePending ? "Scheduling…" : "Schedule attempt"}
                    </Button>
                  </div>
                </form>
              ) : null}

              <ul className="space-y-2">
                {mappingAttempts.map((attempt) => (
                  <li
                    key={attempt.id}
                    className="rounded border border-[var(--issm-border)] p-3 text-sm"
                  >
                    <p>
                      Attempt {attempt.attempt_number} ·{" "}
                      {ADMISSION_ASSESSMENT_ATTEMPT_STATUS_LABELS[attempt.attempt_status]} ·{" "}
                      {ADMISSION_ASSESSMENT_RESULT_LABELS[attempt.result]} ·{" "}
                      {formatDateTime(attempt.scheduled_at)}
                    </p>
                    {attempt.attempt_status === "SCHEDULED" && canSchedule ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <form data-issm-confirm="save"
                          action={async (formData) => {
                            report(await refreshOnOk(cancelAssessmentAction, formData));
                          }}
                        >
                          <input type="hidden" name="institutionId" value={institutionId} />
                          <input type="hidden" name="applicationId" value={applicationId} />
                          <input type="hidden" name="id" value={attempt.id} />
                          <Button type="submit" variant="outline">
                            Cancel
                          </Button>
                        </form>
                        <form data-issm-confirm="save"
                          action={async (formData) => {
                            report(await refreshOnOk(markAssessmentNoShowAction, formData));
                          }}
                        >
                          <input type="hidden" name="institutionId" value={institutionId} />
                          <input type="hidden" name="applicationId" value={applicationId} />
                          <input type="hidden" name="id" value={attempt.id} />
                          <Button type="submit" variant="outline">
                            Mark no-show
                          </Button>
                        </form>
                      </div>
                    ) : null}
                    {canEvaluate &&
                    (attempt.attempt_status === "SCHEDULED" ||
                      attempt.attempt_status === "COMPLETED") ? (
                      <form data-issm-confirm="save"
                        className="mt-2 flex flex-wrap items-end gap-2"
                        action={async (formData) => {
                          report(await refreshOnOk(recordAssessmentResultAction, formData));
                        }}
                      >
                        <input type="hidden" name="institutionId" value={institutionId} />
                        <input type="hidden" name="applicationId" value={applicationId} />
                        <input type="hidden" name="id" value={attempt.id} />
                        <label className="text-xs font-semibold uppercase">
                          Score (max {attempt.maximum_marks}, pass {attempt.pass_marks})
                          <input
                            type="number"
                            name="score"
                            required
                            min={0}
                            max={attempt.maximum_marks}
                            step="0.01"
                            defaultValue={attempt.score ?? ""}
                            className="mt-1 h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                          />
                        </label>
                        <label className="text-xs font-semibold uppercase">
                          Remarks
                          <input
                            name="remarks"
                            defaultValue={attempt.remarks ?? ""}
                            className="mt-1 h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                          />
                        </label>
                        <Button type="submit">
                          {attempt.result === "PENDING" ? "Record result" : "Correct result"}
                        </Button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </AdmissionsSectionCard>
  );
}
