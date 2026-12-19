"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsField,
  AdmissionsSectionCard,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import {
  R1_IN_PROGRESS_DETAIL,
  R1_SCHEDULED_DETAIL,
  r1ProgressionUi,
  r1WaiverReasonError,
  type R1ProgressionEvaluation,
} from "@/lib/admissions/r1-progression";
import {
  completeR1AndMoveToR2Action,
  markR1NotRequiredAction,
} from "@/server/actions/admissions-r1-progression";

export function ApplicationR1ProgressionPanel({
  applicationId,
  institutionId,
  evaluation,
  canCompleteR1,
  canWaiveR1,
  waiverReason,
  onRefresh,
}: {
  applicationId: string;
  institutionId: string;
  evaluation: R1ProgressionEvaluation;
  canCompleteR1: boolean;
  canWaiveR1: boolean;
  waiverReason?: string | null;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const refresh = onRefresh ?? (() => router.refresh());
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const { ask, report } = useGuardedMutation();
  const ui = r1ProgressionUi({ evaluation, canCompleteR1, canWaiveR1 });

  const onComplete = () => {
    if (pending) return;
    void (async () => {
    const accepted = await ask("UPDATE", {
      title: "Move this application to round 2?",
      message: "Are you sure you want to update this information?",
    });
    if (!accepted) return;
    const formData = new FormData();
    formData.set("applicationId", applicationId);
    formData.set("institutionId", institutionId);
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await completeR1AndMoveToR2Action(formData);
      if (result.ok) {
        setMessage(result.message);
        report(result, { success: "Application moved to round 2." });
        refresh();
      } else {
        setError(result.message);
        report({ ok: false, message: result.message });
      }
    });
    })();
  };

  const onWaive = (formData: FormData) => {
    const reason = String(formData.get("reason") ?? "");
    const reasonError = r1WaiverReasonError(reason);
    if (reasonError) {
      setError(reasonError);
      setMessage(null);
      return;
    }
    formData.set("applicationId", applicationId);
    formData.set("institutionId", institutionId);
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await markR1NotRequiredAction(formData);
      if (result.ok) {
        setMessage(result.message);
        report(result);
        refresh();
      } else {
        setError(result.fieldErrors?.reason ?? result.message);
        report({ ok: false, message: result.fieldErrors?.reason ?? result.message });
      }
    });
  };

  const status =
    evaluation.round.detail === R1_SCHEDULED_DETAIL ||
    evaluation.round.detail === R1_IN_PROGRESS_DETAIL
      ? "A MET attempt is still scheduled or in progress, so R1 stays open. It is not marked Not required."
      : evaluation.round.state === "completed"
        ? "R1 is completed. R2 Personal Interview is the current round when it is still open."
        : evaluation.round.state === "not_required"
          ? waiverReason
            ? `R1 is not required. ${waiverReason}`
            : "R1 is not required for this offering. No open MET attempt is holding the round."
          : evaluation.round.detail || "R1 is still open.";

  const blockers = ui.showComplete
    ? []
    : ui.showWaive
      ? evaluation.completeBlockers.filter(
          (item) => item !== "No completed MET pass is on record.",
        )
      : [...evaluation.completeBlockers];

  return (
    <AdmissionsSectionCard
      title="R1 progression"
      description="Move to R2 only from a recorded MET pass, or mark R1 not required with a reason. Scores are never created here."
    >
      <div className="space-y-3">
        <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">{status}</p>
        {evaluation.activeAttemptIds.length > 0 && evaluation.round.state === "completed" ? (
          <p className="m-0 text-sm text-amber-900">
            Programme assessment results already completed R1, and a MET link is still active.
            Cancel that link if the applicant should not sit the test.
          </p>
        ) : null}
        {evaluation.requiresAdditionalApproval ? (
          <p className="m-0 text-sm text-amber-900">
            This MET needs additional approval. It has no score until review is recorded on the
            attempt itself.
          </p>
        ) : null}
        {ui.completeDenied ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            You can see that R1 is ready, but you do not have permission to complete it.
          </p>
        ) : null}
        {error ? (
          <p className="m-0 text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        {message ? <p className="m-0 text-sm text-emerald-800">{message}</p> : null}
        {blockers.length > 0 &&
        (evaluation.round.state === "pending" || evaluation.round.state === "blocked") ? (
          <ul className="m-0 list-disc pl-4 text-sm text-[var(--issm-muted)]">
            {blockers.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : null}
        {ui.showComplete ? (
          <Button type="button" disabled={pending} onClick={onComplete} loading={pending} loadingLabel="Saving…">
            {"Complete R1 & Move to R2"}
          </Button>
        ) : null}
        {ui.showWaive ? (
          <form data-issm-confirm="save" action={onWaive} className="space-y-2">
            <AdmissionsField id="r1-waiver-reason" label="Reason R1 is not required" required>
              <textarea
                id="r1-waiver-reason"
                name="reason"
                required
                minLength={10}
                maxLength={1000}
                rows={3}
                className={admissionsTextareaClassName}
                placeholder="Why this applicant does not need R1"
              />
            </AdmissionsField>
            <Button type="submit" variant="outline" disabled={pending} loading={pending} loadingLabel="Saving…">
              Mark R1 not required
            </Button>
          </form>
        ) : null}
      </div>
    </AdmissionsSectionCard>
  );
}
