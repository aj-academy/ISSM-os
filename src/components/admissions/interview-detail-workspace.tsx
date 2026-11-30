"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  cancelInterviewAction,
  finalizeInterviewAction,
  markInterviewNoShowAction,
  saveInterviewEvaluationDraftAction,
  startInterviewAction,
  submitInterviewEvaluationAction,
  type AdmissionsInterviewActionResult,
} from "@/server/actions/admissions-interviews";
import {
  ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS,
  ADMISSION_INTERVIEW_FINAL_RECOMMENDATIONS,
  ADMISSION_INTERVIEW_PANEL_RECOMMENDATION_LABELS,
  ADMISSION_INTERVIEW_PANEL_RECOMMENDATIONS,
  ADMISSION_INTERVIEW_STATUS_LABELS,
  type AdmissionInterview,
  type AdmissionInterviewCriterion,
  type AdmissionInterviewEvaluation,
  type AdmissionInterviewEvent,
  type AdmissionInterviewPanelAssignment,
} from "@/types/admissions";

type InterviewDetail = {
  interview: AdmissionInterview;
  panel: AdmissionInterviewPanelAssignment[];
  evaluations: AdmissionInterviewEvaluation[];
  criteria: AdmissionInterviewCriterion[];
  events: AdmissionInterviewEvent[];
};

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

export function InterviewDetailWorkspace({
  detail,
  institutionId,
  myEvaluation,
  criteria,
  canManage,
  canEvaluate,
  isAssigned,
  canSchedule,
}: {
  detail: InterviewDetail;
  institutionId: string;
  myEvaluation: AdmissionInterviewEvaluation | null;
  criteria: AdmissionInterviewCriterion[];
  canManage: boolean;
  canEvaluate: boolean;
  isAssigned: boolean;
  canSchedule: boolean;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const interview = detail.interview;
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scoreDefaults = useMemo(() => {
    const map = new Map<string, { score: string; remarks: string }>();
    for (const criterion of criteria) {
      const existing = myEvaluation?.scores?.find(
        (score) => score.criterion_id === criterion.id,
      );
      map.set(criterion.id, {
        score: existing?.score != null ? String(existing.score) : "",
        remarks: existing?.remarks ?? "",
      });
    }
    return map;
  }, [criteria, myEvaluation]);

  const [scores, setScores] = useState(() => {
    const initial: Record<string, { score: string; remarks: string }> = {};
    for (const [id, value] of scoreDefaults.entries()) {
      initial[id] = value;
    }
    return initial;
  });

  const refreshOnOk = async (
    action: (formData: FormData) => Promise<AdmissionsInterviewActionResult>,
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

  const buildScoresJson = () =>
    JSON.stringify(
      criteria.map((criterion) => ({
        criterionId: criterion.id,
        score: Number(scores[criterion.id]?.score || 0),
        remarks: scores[criterion.id]?.remarks || null,
      })),
    );

  const [finalizeResult, finalizeAction, finalizePending] = useActionState(
    async (_prev: AdmissionsInterviewActionResult | null, formData: FormData) =>
      refreshOnOk(finalizeInterviewAction, formData),
    null,
  );
  useActionResultToast(finalizeResult);

  const [draftResult, draftAction, draftPending] = useActionState(
    async (_prev: AdmissionsInterviewActionResult | null, formData: FormData) => {
      formData.set("scoresJson", buildScoresJson());
      return refreshOnOk(saveInterviewEvaluationDraftAction, formData);
    },
    null,
  );
  useActionResultToast(draftResult);

  const [submitResult, submitAction, submitPending] = useActionState(
    async (_prev: AdmissionsInterviewActionResult | null, formData: FormData) => {
      formData.set("scoresJson", buildScoresJson());
      const draft = await saveInterviewEvaluationDraftAction(formData);
      if (!draft.ok) {
        setMessage(null);
        setError(draft.message);
        return draft;
      }
      const submitData = new FormData();
      submitData.set("institutionId", institutionId);
      submitData.set("interviewId", interview.id);
      submitData.set("applicationId", interview.application_id);
      submitData.set(
        "evaluationId",
        draft.id ?? String(formData.get("evaluationId") ?? myEvaluation?.id ?? ""),
      );
      submitData.set("recommendation", String(formData.get("recommendation") ?? ""));
      submitData.set("remarks", String(formData.get("remarks") ?? ""));
      return refreshOnOk(submitInterviewEvaluationAction, submitData);
    },
    null,
  );
  useActionResultToast(submitResult);

  const evaluationOpen =
    interview.status === "SCHEDULED" || interview.status === "IN_PROGRESS";
  const showScorecard =
    canEvaluate && isAssigned && evaluationOpen && myEvaluation?.status !== "SUBMITTED";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-sm text-[var(--issm-muted)]">
            {interview.application_number ?? interview.application_id}
          </p>
          <p className="text-sm text-[var(--issm-muted)]">
            {interview.applicant_name || "Applicant"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/admissions/interviews">Back to interviews</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/admissions/applications/${interview.application_id}`}>
              View application
            </Link>
          </Button>
        </div>
      </div>

      {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
      {error ||
      (finalizeResult && !finalizeResult.ok) ||
      (draftResult && !draftResult.ok) ||
      (submitResult && !submitResult.ok) ? (
        <p className="text-sm text-red-700" role="alert">
          {error ??
            finalizeResult?.message ??
            draftResult?.message ??
            submitResult?.message}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{interview.round_name ?? "Interview"}</CardTitle>
          <CardDescription>
            {ADMISSION_INTERVIEW_STATUS_LABELS[interview.status]} · {interview.mode} ·{" "}
            {formatDateTime(interview.scheduled_at)}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm md:grid-cols-2">
          <p>
            <span className="font-semibold">Round:</span> {interview.round_code ?? "—"}
          </p>
          <p>
            <span className="font-semibold">Attempt:</span> {interview.attempt_number}
          </p>
          <p>
            <span className="font-semibold">Duration:</span> {interview.duration_minutes} min
          </p>
          <p>
            <span className="font-semibold">Venue / link:</span>{" "}
            {interview.venue || interview.meeting_link || "—"}
          </p>
          <p>
            <span className="font-semibold">Final score:</span>{" "}
            {interview.final_score != null ? interview.final_score : "—"}
          </p>
          <p>
            <span className="font-semibold">Final recommendation:</span>{" "}
            {interview.final_recommendation
              ? ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS[
                  interview.final_recommendation
                ]
              : "—"}
          </p>
          {interview.remarks ? (
            <p className="md:col-span-2">
              <span className="font-semibold">Remarks:</span> {interview.remarks}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {(canSchedule || canManage) && interview.status === "SCHEDULED" ? (
        <Card>
          <CardHeader>
            <CardTitle>Lifecycle</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <form data-issm-confirm="save"
              action={async (formData) => {
                report(await refreshOnOk(startInterviewAction, formData));
              }}
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="applicationId" value={interview.application_id} />
              <input type="hidden" name="id" value={interview.id} />
              <Button type="submit" variant="outline">
                Start interview
              </Button>
            </form>
            <form data-issm-confirm="save"
              action={async (formData) => {
                report(await refreshOnOk(markInterviewNoShowAction, formData));
              }}
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="applicationId" value={interview.application_id} />
              <input type="hidden" name="id" value={interview.id} />
              <Button type="submit" variant="outline">
                Mark no-show
              </Button>
            </form>
            <form data-issm-confirm="save"
              className="flex flex-wrap items-end gap-2"
              action={async (formData) => {
                report(await refreshOnOk(cancelInterviewAction, formData));
              }}
            >
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="applicationId" value={interview.application_id} />
              <input type="hidden" name="id" value={interview.id} />
              <label className="text-xs font-semibold uppercase">
                Cancel reason
                <input
                  name="reason"
                  required
                  className="mt-1 h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                />
              </label>
              <Button type="submit" variant="outline">
                Cancel
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Panel</CardTitle>
          <CardDescription>
            {detail.panel.filter((row) => row.status === "ACTIVE").length} active members
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {detail.panel.map((member) => (
              <li key={member.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
                <span>
                  {member.user_name ?? member.user_id}{" "}
                  <span className="text-xs text-[var(--issm-muted)]">
                    ({member.role_code ?? "PANEL"})
                  </span>
                </span>
                <span className="text-xs uppercase text-[var(--issm-muted)]">
                  {member.status}
                </span>
              </li>
            ))}
            {detail.panel.length === 0 ? (
              <li className="p-3 text-sm text-[var(--issm-muted)]">No panel assigned.</li>
            ) : null}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Evaluations</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {detail.evaluations.map((evaluation) => (
              <li
                key={evaluation.id}
                className="rounded border border-[var(--issm-border)] p-3 text-sm"
              >
                <p className="font-semibold">
                  {evaluation.evaluator_name ?? evaluation.evaluator_user_id}
                </p>
                <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                  {evaluation.status}
                  {evaluation.recommendation
                    ? ` · ${ADMISSION_INTERVIEW_PANEL_RECOMMENDATION_LABELS[evaluation.recommendation]}`
                    : ""}
                  {evaluation.total_score != null ? ` · score ${evaluation.total_score}` : ""}
                </p>
                {evaluation.remarks ? (
                  <p className="mt-1 text-[var(--issm-muted)]">{evaluation.remarks}</p>
                ) : null}
              </li>
            ))}
            {detail.evaluations.length === 0 ? (
              <li className="text-sm text-[var(--issm-muted)]">No evaluations yet.</li>
            ) : null}
          </ul>
        </CardContent>
      </Card>

      {showScorecard ? (
        <Card>
          <CardHeader>
            <CardTitle>Your scorecard</CardTitle>
            <CardDescription>Save a draft, then submit with a recommendation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-3">
              {criteria.map((criterion) => (
                <li
                  key={criterion.id}
                  className="rounded border border-[var(--issm-border)] p-3"
                >
                  <p className="text-sm font-semibold">
                    {criterion.name}{" "}
                    <span className="font-mono text-xs text-[var(--issm-muted)]">
                      {criterion.code}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    Max {criterion.maximum_score}
                    {criterion.is_required ? " · Required" : ""}
                  </p>
                  <div className="mt-2 grid gap-2 md:grid-cols-2">
                    <label className="text-xs font-semibold uppercase">
                      Score
                      <input
                        type="number"
                        min={0}
                        max={criterion.maximum_score}
                        step="0.01"
                        required={criterion.is_required}
                        value={scores[criterion.id]?.score ?? ""}
                        onChange={(event) =>
                          setScores((current) => ({
                            ...current,
                            [criterion.id]: {
                              score: event.target.value,
                              remarks: current[criterion.id]?.remarks ?? "",
                            },
                          }))
                        }
                        className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold uppercase">
                      Remarks
                      <input
                        value={scores[criterion.id]?.remarks ?? ""}
                        onChange={(event) =>
                          setScores((current) => ({
                            ...current,
                            [criterion.id]: {
                              score: current[criterion.id]?.score ?? "",
                              remarks: event.target.value,
                            },
                          }))
                        }
                        className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      />
                    </label>
                  </div>
                </li>
              ))}
              {criteria.length === 0 ? (
                <li className="text-sm text-[var(--issm-muted)]">
                  No active criteria are configured for this round.
                </li>
              ) : null}
            </ul>

            <form data-issm-confirm="save" action={draftAction} className="space-y-3">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="interviewId" value={interview.id} />
              <input type="hidden" name="applicationId" value={interview.application_id} />
              <label className="block text-xs font-semibold uppercase">
                Recommendation
                <select
                  name="recommendation"
                  defaultValue={myEvaluation?.recommendation ?? ""}
                  className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                >
                  <option value="">Select (optional for draft)</option>
                  {ADMISSION_INTERVIEW_PANEL_RECOMMENDATIONS.map((value) => (
                    <option key={value} value={value}>
                      {ADMISSION_INTERVIEW_PANEL_RECOMMENDATION_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold uppercase">
                Remarks
                <textarea
                  name="remarks"
                  rows={2}
                  defaultValue={myEvaluation?.remarks ?? ""}
                  className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-2 py-1 text-sm"
                />
              </label>
              <Button type="submit" variant="outline" disabled={draftPending} loading={draftPending} loadingLabel="Saving…">
                Save draft
              </Button>
            </form>

            <form data-issm-confirm="save" action={submitAction} className="space-y-3">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="interviewId" value={interview.id} />
              <input type="hidden" name="applicationId" value={interview.application_id} />
              <input type="hidden" name="evaluationId" value={myEvaluation?.id ?? ""} />
              <label className="block text-xs font-semibold uppercase">
                Recommendation
                <select
                  name="recommendation"
                  required
                  defaultValue={myEvaluation?.recommendation ?? "RECOMMEND"}
                  className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                >
                  {ADMISSION_INTERVIEW_PANEL_RECOMMENDATIONS.map((value) => (
                    <option key={value} value={value}>
                      {ADMISSION_INTERVIEW_PANEL_RECOMMENDATION_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold uppercase">
                Remarks
                <textarea
                  name="remarks"
                  rows={2}
                  defaultValue={myEvaluation?.remarks ?? ""}
                  className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-2 py-1 text-sm"
                />
              </label>
              <Button type="submit" disabled={submitPending} loading={submitPending} loadingLabel="Submitting…">
                Submit evaluation
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {isAssigned && myEvaluation?.status === "SUBMITTED" ? (
        <Card>
          <CardHeader>
            <CardTitle>Your submitted evaluation</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p>
              Recommendation:{" "}
              {myEvaluation.recommendation
                ? ADMISSION_INTERVIEW_PANEL_RECOMMENDATION_LABELS[myEvaluation.recommendation]
                : "—"}
            </p>
            <p>Total score: {myEvaluation.total_score ?? "—"}</p>
            {myEvaluation.remarks ? <p className="mt-1">{myEvaluation.remarks}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {canManage &&
      (interview.status === "IN_PROGRESS" || interview.status === "SCHEDULED") ? (
        <Card>
          <CardHeader>
            <CardTitle>Finalize interview</CardTitle>
            <CardDescription>
              Managers can finalize after panel evaluations are complete.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form data-issm-confirm="save" action={finalizeAction} className="space-y-3">
              <input type="hidden" name="institutionId" value={institutionId} />
              <input type="hidden" name="applicationId" value={interview.application_id} />
              <input type="hidden" name="id" value={interview.id} />
              <label className="block text-xs font-semibold uppercase">
                Final recommendation
                <select
                  name="recommendation"
                  required
                  defaultValue="RECOMMENDED"
                  className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                >
                  {ADMISSION_INTERVIEW_FINAL_RECOMMENDATIONS.map((value) => (
                    <option key={value} value={value}>
                      {ADMISSION_INTERVIEW_FINAL_RECOMMENDATION_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold uppercase">
                Remarks
                <textarea
                  name="remarks"
                  rows={2}
                  className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-2 py-1 text-sm"
                />
              </label>
              <Button type="submit" disabled={finalizePending} loading={finalizePending} loadingLabel="Finalizing…">
                Finalize interview
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Event history</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm">
            {detail.events.map((event) => (
              <li key={event.id} className="rounded border border-[var(--issm-border)] p-3">
                <p className="font-semibold">{event.event_type}</p>
                <p className="text-xs text-[var(--issm-muted)]">
                  {formatDateTime(event.performed_at)}
                  {event.from_status || event.to_status
                    ? ` · ${event.from_status ?? "—"} → ${event.to_status ?? "—"}`
                    : ""}
                </p>
                {event.reason ? <p className="mt-1">{event.reason}</p> : null}
              </li>
            ))}
            {detail.events.length === 0 ? (
              <li className="text-[var(--issm-muted)]">No events recorded.</li>
            ) : null}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
