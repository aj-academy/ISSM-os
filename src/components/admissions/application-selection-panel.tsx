"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  makeSelectionDecisionAction,
  type AdmissionsSelectionOfferActionResult,
} from "@/server/actions/admissions-selection-offers";
import {
  ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS,
  ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS,
  ADMISSION_SELECTION_DECISION_LABELS,
  type AdmissionApplicationSelectionPanel,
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

const DECISION_OPTIONS = ["SELECTED", "WAITLISTED", "REJECTED", "HOLD"] as const;

export function ApplicationSelectionPanel({
  applicationId,
  institutionId,
  panel,
  canManage,
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationSelectionPanel;
  canManage: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { readiness, decision, events, interviewRecommendation } = panel;
  const currentDecision = decision?.decision ?? "PENDING";

  const refreshOnOk = async (
    action: (formData: FormData) => Promise<AdmissionsSelectionOfferActionResult>,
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

  const [decideResult, decideAction, decidePending] = useActionState(
    async (_prev: AdmissionsSelectionOfferActionResult | null, formData: FormData) =>
      refreshOnOk(makeSelectionDecisionAction, formData),
    null,
  );
  useActionResultToast(decideResult);

  const checklist = [
    {
      ok: readiness.applicationReady,
      label: "Application submitted",
      detail: readiness.applicationStatus ?? "—",
    },
    {
      ok: readiness.documentsReady,
      label: "Documents complete",
      detail: readiness.documentsSummary,
    },
    {
      ok: readiness.eligibilityReady,
      label: "Eligibility",
      detail: readiness.eligibilityStatus
        ? ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[readiness.eligibilityStatus]
        : "Not reviewed",
    },
    {
      ok: readiness.assessmentReady,
      label: "Assessments",
      detail: readiness.assessmentSummary,
    },
    {
      ok: readiness.interviewReady,
      label: "Interviews",
      detail: readiness.interviewSummary,
    },
  ];

  return (
    <AdmissionsSectionCard
      title="Selection"
      description={
          <>
            Decision: {ADMISSION_SELECTION_DECISION_LABELS[currentDecision]}
          {interviewRecommendation
            ? ` · Interview: ${ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS[interviewRecommendation]}`
            : ""}
          </>
        }
    >
      <div className="space-y-4">
        {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
        {error || (decideResult && !decideResult.ok) ? (
          <p className="text-sm text-red-700" role="alert">
            {error ?? decideResult?.message}
          </p>
        ) : null}

        <ul className="space-y-2 text-sm">
          {checklist.map((item) => (
            <li
              key={item.label}
              className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--issm-border)] pb-2"
            >
              <span>
                <span className={item.ok ? "text-emerald-800" : "text-amber-800"}>
                  {item.ok ? "Ready" : "Blocked"}
                </span>
                {" · "}
                <span className="font-semibold">{item.label}</span>
              </span>
              <span className="text-[var(--issm-muted)]">{item.detail}</span>
            </li>
          ))}
        </ul>

        {readiness.blockers.length > 0 ? (
          <p className="text-sm text-amber-900">Blockers: {readiness.blockers.join(" ")}</p>
        ) : (
          <p className="text-sm text-emerald-800">Application is ready for a selection decision.</p>
        )}

        {decision?.decision_reason ? (
          <p className="text-sm">
            <span className="font-semibold">Reason:</span> {decision.decision_reason}
          </p>
        ) : null}
        {decision?.remarks ? (
          <p className="text-sm">
            <span className="font-semibold">Remarks:</span> {decision.remarks}
          </p>
        ) : null}
        {decision?.override_interview ? (
          <p className="text-sm text-amber-900">
            This decision overrode the interview recommendation.
          </p>
        ) : null}

        {canManage ? (
          <form data-issm-confirm="save"
            action={decideAction}
            className="space-y-3 rounded border border-[var(--issm-border)] p-3"
          >
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <label className="block text-xs font-semibold uppercase">
              Decision
              <select
                name="decision"
                required
                defaultValue={currentDecision === "PENDING" ? "SELECTED" : currentDecision}
                className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              >
                {DECISION_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {ADMISSION_SELECTION_DECISION_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold uppercase">
              Reason
              <input
                name="decisionReason"
                defaultValue={decision?.decision_reason ?? ""}
                className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                placeholder="Required for Rejected / Hold"
              />
            </label>
            <label className="block text-xs font-semibold uppercase">
              Remarks
              <textarea
                name="remarks"
                defaultValue={decision?.remarks ?? ""}
                rows={3}
                className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
                placeholder="Required when overriding interview recommendation"
              />
            </label>
            <Button type="submit" disabled={decidePending}>
              {decidePending ? "Saving…" : "Record decision"}
            </Button>
          </form>
        ) : null}

        {events.length > 0 ? (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              History
            </p>
            <ul className="space-y-2 text-sm">
              {events.map((event) => (
                <li key={event.id} className="border-b border-[var(--issm-border)] pb-2">
                  <p className="font-medium">
                    {event.event_type.replaceAll("_", " ")}
                    {event.from_decision || event.to_decision
                      ? ` · ${event.from_decision ?? "—"} → ${event.to_decision ?? "—"}`
                      : ""}
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {formatDateTime(event.performed_at)}
                    {event.reason ? ` · ${event.reason}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </AdmissionsSectionCard>
  );
}
