"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsField,
  AdmissionsSectionCard,
  admissionsControlClassName,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import { ADMISSION_BUSINESS_ROUND_LABELS } from "@/lib/admissions/business-journey";
import {
  STAGE_EXCEPTION_APPROVAL,
  stageExceptionOptions,
  stageExceptionReasonError,
  type AdmissionStageExceptionStage,
  type StageExceptionEvent,
  type StageExceptionEvidence,
} from "@/lib/admissions/stage-administration";
import { applyAdmissionStageExceptionAction } from "@/server/actions/admissions-stage-administration";

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

export function ApplicationStageAdministrationPanel({
  applicationId,
  institutionId,
  currentStageLabel,
  evidence,
  history,
  embedded = false,
  onRefresh,
}: {
  applicationId: string;
  institutionId: string;
  currentStageLabel: string;
  evidence: StageExceptionEvidence;
  history: StageExceptionEvent[];
  /** Skip section-card chrome when hosted in a modal/drawer. */
  embedded?: boolean;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const refresh = onRefresh ?? (() => router.refresh());
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [choice, setChoice] = useState("");
  const options = useMemo(() => stageExceptionOptions(evidence), [evidence]);
  const selected = options.find((option) => `${option.action}:${option.stageId}` === choice) ?? null;

  const onSubmit = (formData: FormData) => {
    if (!selected) {
      setError("Choose a permitted stage.");
      return;
    }
    const reason = String(formData.get("reason") ?? "");
    const reasonError = stageExceptionReasonError(reason);
    if (reasonError) {
      setError(reasonError);
      return;
    }
    formData.set("applicationId", applicationId);
    formData.set("institutionId", institutionId);
    formData.set("stageId", selected.stageId);
    formData.set("action", selected.action);
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await applyAdmissionStageExceptionAction(formData);
      if (result.ok) {
        setMessage(result.message);
        setChoice("");
        refresh();
      } else {
        setError(result.fieldErrors?.reason ?? result.message);
      }
    });
  };

  const body = (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2 text-sm">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Current stage
          </p>
          <p className="m-0 font-semibold text-[var(--issm-ink)]">{currentStageLabel}</p>
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Required approval
          </p>
          <p className="m-0">{STAGE_EXCEPTION_APPROVAL}</p>
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Waived stages
          </p>
          {evidence.activeWaivers.length === 0 ? (
            <p className="m-0 text-[var(--issm-muted)]">None</p>
          ) : (
            <ul className="m-0 list-disc pl-4">
              {evidence.activeWaivers.map((stageId) => (
                <li key={stageId}>{ADMISSION_BUSINESS_ROUND_LABELS[stageId]}</li>
              ))}
            </ul>
          )}
        </div>

        <form data-issm-confirm="save" action={onSubmit} className="space-y-2">
          <AdmissionsField id="stage-exception-target" label="Target destination">
            <select
              id="stage-exception-target"
              className={admissionsControlClassName}
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
            >
            <option value="">Select a permitted stage</option>
            {options.map((option) => (
              <option key={`${option.action}:${option.stageId}`} value={`${option.action}:${option.stageId}`}>
                {option.action === "WAIVE" ? "Waive" : "Reopen"}{" "}
                {ADMISSION_BUSINESS_ROUND_LABELS[option.stageId as AdmissionStageExceptionStage]}
              </option>
            ))}
            </select>
          </AdmissionsField>
          {options.length === 0 ? (
            <p className="m-0 text-sm text-[var(--issm-muted)]">
              No administrative exception is available. Assessment, interview, payment, offer,
              confirmation, and handover records stay on their own actions.
            </p>
          ) : null}
          {selected ? (
            <div className="rounded border border-[var(--issm-border)] bg-[var(--issm-surface)] px-3 py-2 text-sm">
              <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Outstanding requirements
              </p>
              <p className="m-0 mt-1">
                {selected.outstanding.length === 0 ? "None for this exception." : selected.outstanding.join(" ")}
              </p>
              <p className="m-0 mt-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Consequence
              </p>
              <p className="m-0 mt-1">{selected.consequence}</p>
            </div>
          ) : null}
          <AdmissionsField id="stage-exception-reason" label="Reason" required>
            <textarea
              id="stage-exception-reason"
              name="reason"
              required
              minLength={10}
              maxLength={1000}
              rows={3}
              className={admissionsTextareaClassName}
              placeholder="Why this exception is allowed"
            />
          </AdmissionsField>
          {error ? (
            <p className="m-0 text-sm text-red-700" role="alert">
              {error}
            </p>
          ) : null}
          {message ? <p className="m-0 text-sm text-emerald-800">{message}</p> : null}
          <Button type="submit" disabled={pending || !selected} loading={pending} loadingLabel="Saving…">
            Confirm stage exception
          </Button>
        </form>
      </div>

      <div className="mt-4">
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Stage history
        </p>
        {history.length === 0 ? (
          <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">No stage exceptions recorded.</p>
        ) : (
          <ol className="m-0 mt-2 list-decimal space-y-2 pl-4 text-sm">
            {history.map((event) => (
              <li key={event.id}>
                <span className="font-semibold">
                  {event.action === "WAIVE" ? "Waived" : "Reopened"}{" "}
                  {ADMISSION_BUSINESS_ROUND_LABELS[event.stageId]}
                </span>
                <span className="text-[var(--issm-muted)]">
                  {" "}
                  · {event.actorRole} · {formatWhen(event.performedAt)}
                </span>
                <p className="m-0 text-[var(--issm-muted)]">{event.reason}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );

  if (embedded) {
    return (
      <div className="space-y-2" data-stage-admin-embedded="true">
        <p className="m-0 text-xs text-[var(--issm-muted)]">
          Record a permitted exception. This does not create scores, interview evaluations,
          payments, offer acceptance, confirmation, or enrolment.
        </p>
        {body}
      </div>
    );
  }

  return (
    <AdmissionsSectionCard
      title="Manage Admission Stage"
      description="Record a permitted exception. This does not create scores, interview evaluations, payments, offer acceptance, confirmation, or enrolment."
    >
      {body}
    </AdmissionsSectionCard>
  );
}
