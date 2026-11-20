"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  finalizeEligibilityReviewAction,
  reopenEligibilityReviewAction,
  startEligibilityReviewAction,
  updateEligibilityRuleResultAction,
  type AdmissionsPhase5ActionResult,
} from "@/server/actions/admissions-phase5";
import {
  ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS,
  ADMISSION_ELIGIBILITY_RULE_CATEGORY_LABELS,
  ADMISSION_ELIGIBILITY_RULE_RESULT_STATUS_LABELS,
  ADMISSION_ELIGIBILITY_RULE_RESULT_STATUSES,
  type AdmissionEligibilityReviewDetail,
} from "@/types/admissions";

export function ApplicationEligibilityPanel({
  applicationId,
  institutionId,
  detail,
  canReview,
  embedded = false,
  identityLabel,
}: {
  applicationId: string;
  institutionId: string;
  detail: AdmissionEligibilityReviewDetail;
  canReview: boolean;
  /** When true, skip section-card chrome for modal/drawer hosts. */
  embedded?: boolean;
  /** Applicant + application identity shown inside popup workflows. */
  identityLabel?: string;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const busyRef = useRef(false);
  const review = detail.review;
  const docs = detail.documentCompleteness;

  const refreshOnOk = async (
    action: (formData: FormData) => Promise<AdmissionsPhase5ActionResult>,
    formData: FormData,
    key: string,
  ) => {
    if (busyRef.current) {
      return { ok: false as const, message: "Please wait for the current save to finish." };
    }
    busyRef.current = true;
    setBusyKey(key);
    try {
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
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  };

  const [startResult, startAction, startPending] = useActionState(
    async (_prev: AdmissionsPhase5ActionResult | null, formData: FormData) =>
      refreshOnOk(startEligibilityReviewAction, formData, "start"),
    null,
  );
  useActionResultToast(startResult);

  const satisfied = detail.results.filter((row) => row.result_status === "SATISFIED").length;
  const mandatory = detail.results.filter((row) => row.is_mandatory !== false).length;
  const saving = busyKey != null || startPending;

  const body = (
      <div className="space-y-4">
        {identityLabel ? (
          <p className="m-0 rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)]/60 px-3 py-2 text-sm text-[var(--issm-ink)]">
            {identityLabel}
          </p>
        ) : null}
        {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
        {error || (startResult && !startResult.ok) ? (
          <p className="text-sm text-red-700" role="alert">
            {error ?? startResult?.message}
          </p>
        ) : null}

        <div className="grid gap-2 text-sm md:grid-cols-3">
          <p>
            <span className="font-semibold">Required documents verified:</span>{" "}
            {docs.requiredVerified} / {docs.requiredTotal}
          </p>
          <p>
            <span className="font-semibold">Missing:</span> {docs.requiredMissing}
          </p>
          <p>
            <span className="font-semibold">Rejected:</span> {docs.requiredRejected}
          </p>
        </div>
        {!review && canReview ? (
          <form data-issm-confirm="save" action={startAction}>
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <Button type="submit" disabled={saving}>
              {startPending || busyKey === "start" ? "Starting…" : "Start eligibility review"}
            </Button>
          </form>
        ) : null}

        {review ? (
          <>
            <p className="text-sm">
              Rule results: {satisfied} / {mandatory || detail.results.length} satisfied
              {review.conditions ? (
                <>
                  {" "}
                  · Conditions: <span className="font-medium">{review.conditions}</span>
                </>
              ) : null}
              {review.decision_reason ? (
                <>
                  {" "}
                  · Reason: <span className="font-medium">{review.decision_reason}</span>
                </>
              ) : null}
            </p>

            <ul className="space-y-3">
              {detail.results.map((result) => (
                <li
                  key={result.id}
                  className="rounded border border-[var(--issm-border)] p-3 text-sm"
                >
                  <p className="font-semibold">
                    {result.rule_name ?? "Rule"}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">
                      {result.rule_code}
                    </span>
                  </p>
                  <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                    {result.rule_category
                      ? ADMISSION_ELIGIBILITY_RULE_CATEGORY_LABELS[result.rule_category]
                      : "Rule"}{" "}
                    ·{" "}
                    {ADMISSION_ELIGIBILITY_RULE_RESULT_STATUS_LABELS[result.result_status]}
                    {result.is_mandatory === false ? " · Optional" : " · Mandatory"}
                  </p>
                  {canReview && review.status === "IN_REVIEW" ? (
                    <form data-issm-confirm="save"
                      className="mt-2 flex flex-wrap items-end gap-2"
                      action={async (formData) => {
                        report(
                          await refreshOnOk(
                            updateEligibilityRuleResultAction,
                            formData,
                            `rule:${result.id}`,
                          ),
                        );
                      }}
                    >
                      <input type="hidden" name="institutionId" value={institutionId} />
                      <input type="hidden" name="applicationId" value={applicationId} />
                      <input type="hidden" name="id" value={result.id} />
                      <label className="text-xs font-semibold uppercase">
                        Result
                        <select
                          name="resultStatus"
                          defaultValue={result.result_status}
                          className="mt-1 h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                        >
                          {ADMISSION_ELIGIBILITY_RULE_RESULT_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {ADMISSION_ELIGIBILITY_RULE_RESULT_STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs font-semibold uppercase">
                        Remarks
                        <input
                          name="remarks"
                          defaultValue={result.remarks ?? ""}
                          className="mt-1 h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                        />
                      </label>
                      <Button type="submit" variant="outline" disabled={saving}>
                        {busyKey === `rule:${result.id}` ? "Saving…" : "Save"}
                      </Button>
                    </form>
                  ) : result.remarks ? (
                    <p className="mt-1 text-[var(--issm-muted)]">{result.remarks}</p>
                  ) : null}
                </li>
              ))}
              {detail.results.length === 0 ? (
                <li className="text-sm text-[var(--issm-muted)]">
                  No active eligibility rules are configured for this offering.
                </li>
              ) : null}
            </ul>

            {canReview && review.status === "IN_REVIEW" ? (
              <div className="space-y-3 rounded border border-[var(--issm-border)] p-3">
                <p className="text-sm font-semibold">Finalize decision</p>
                {(["ELIGIBLE", "CONDITIONALLY_ELIGIBLE", "NOT_ELIGIBLE", "PENDING_INFORMATION"] as const).map(
                  (status) => (
                    <form data-issm-confirm="save"
                      key={status}
                      className="space-y-2"
                      action={async (formData) => {
                        report(
                          await refreshOnOk(
                            finalizeEligibilityReviewAction,
                            formData,
                            `finalize:${status}`,
                          ),
                        );
                      }}
                    >
                      <input type="hidden" name="institutionId" value={institutionId} />
                      <input type="hidden" name="applicationId" value={applicationId} />
                      <input type="hidden" name="id" value={review.id} />
                      <input type="hidden" name="toStatus" value={status} />
                      {status === "CONDITIONALLY_ELIGIBLE" ? (
                        <label className="block text-xs font-semibold uppercase">
                          Conditions
                          <textarea
                            name="conditions"
                            required
                            rows={2}
                            className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-2 py-1 text-sm"
                          />
                        </label>
                      ) : null}
                      {status === "NOT_ELIGIBLE" ? (
                        <label className="block text-xs font-semibold uppercase">
                          Decision reason
                          <textarea
                            name="decisionReason"
                            required
                            rows={2}
                            className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-2 py-1 text-sm"
                          />
                        </label>
                      ) : null}
                      <Button
                        type="submit"
                        variant={status === "ELIGIBLE" ? "default" : "outline"}
                        disabled={saving}
                      >
                        {busyKey === `finalize:${status}`
                          ? "Saving…"
                          : `Mark ${ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[status]}`}
                      </Button>
                    </form>
                  ),
                )}
              </div>
            ) : null}

            {canReview &&
            review.status !== "IN_REVIEW" &&
            review.status !== "PENDING" ? (
              <form data-issm-confirm="save"
                action={async (formData) => {
                  report(
                    await refreshOnOk(reopenEligibilityReviewAction, formData, "reopen"),
                  );
                }}
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="applicationId" value={applicationId} />
                <input type="hidden" name="id" value={review.id} />
                <Button type="submit" variant="outline" disabled={saving}>
                  {busyKey === "reopen" ? "Reopening…" : "Reopen review"}
                </Button>
              </form>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-[var(--issm-muted)]">
            No eligibility review has been started for this application.
          </p>
        )}
      </div>
  );

  if (embedded) {
    return (
      <div className="space-y-2" data-eligibility-embedded="true">
        <p className="m-0 text-xs text-[var(--issm-muted)]">
          {review
            ? ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[review.status]
            : "Not started"}{" "}
          · Documents: {docs.summary}
        </p>
        {body}
      </div>
    );
  }

  return (
    <AdmissionsSectionCard
      title="Eligibility"
      description={
        <>
          {review
            ? ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[review.status]
            : "Not started"}{" "}
          · Documents: {docs.summary}
        </>
      }
    >
      {body}
    </AdmissionsSectionCard>
  );
}
