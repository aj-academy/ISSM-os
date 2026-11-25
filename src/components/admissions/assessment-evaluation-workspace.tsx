"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  isCounselorOfficialScore,
  isManualReviewQuestion,
  staffEvaluationLabel,
} from "@/lib/admissions/assessment-evaluation";
import type { MetAttemptStaffDetail } from "@/lib/admissions/met-runner";
import { recordAssessmentEvaluationAction } from "@/server/actions/admissions-met-runner";
import { AssessmentMonitoringLaunchButton } from "@/components/admissions/assessment-monitoring-modal";
import {
  AdmissionsSectionCard,
  admissionsControlClassName,
} from "@/components/admissions/ui";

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

function answerText(value: unknown[]) {
  if (value.length === 0) return "No answer submitted.";
  return value.map((item) => String(item)).join(", ");
}

export function AssessmentEvaluationWorkspace({
  attempt,
  institutionId,
  canEvaluate,
}: {
  attempt: MetAttemptStaffDetail;
  institutionId: string;
  canEvaluate: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const official = isCounselorOfficialScore(attempt);
  const locked = attempt.evaluation_status === "FINAL";

  const submit = (formData: FormData) => {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await recordAssessmentEvaluationAction(formData);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMessage(result.message);
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-sm">
        <Link className="underline" href="/admissions/assessments">
          Assessment Center
        </Link>
        {attempt.application_id ? (
          <>
            {" · "}
            <Link className="underline" href={`/admissions/applications/${attempt.application_id}`}>
              Applicant file
            </Link>
          </>
        ) : null}
      </p>

      <AdmissionsSectionCard
        title={attempt.test_title ?? "Assessment"}
        description={`Attempt ${attempt.attempt_number} · Submitted ${formatDateTime(attempt.submitted_at)}`}
      >
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-[var(--issm-muted)]">Maximum marks</dt>
            <dd>{official ? (attempt.max_score ?? "—") : (attempt.draft_max_score ?? attempt.max_score ?? "—")}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Scored marks</dt>
            <dd>{official ? (attempt.score ?? "—") : "Not official"}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Percentage</dt>
            <dd>{official ? `${attempt.percentage ?? "—"}%` : "—"}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Evaluation status</dt>
            <dd>{staffEvaluationLabel(attempt.evaluation_status)}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Result</dt>
            <dd>{official ? attempt.result : "Not finalized"}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Monitoring warnings</dt>
            <dd>
              {attempt.monitoring_events > 0
                ? `${attempt.monitoring_events}. These do not change the result.`
                : "None"}
            </dd>
          </div>
        </dl>
        <div className="mt-3">
          <AssessmentMonitoringLaunchButton
            attemptId={attempt.id}
            label="View Monitoring"
          />
        </div>
        <div className="mt-3">
          <AssessmentMonitoringLaunchButton
            attemptId={attempt.id}
            label="View Monitoring"
          />
        </div>
        {attempt.evaluator_remarks ? (
          <p className="mt-3 text-sm">Evaluator remarks: {attempt.evaluator_remarks}</p>
        ) : null}
        {attempt.delivery_mode === "HTML" && canEvaluate ? (
          <p className="mt-3 text-sm text-amber-900">
            Unverified score from the HTML page: {attempt.client_reported_score ?? "—"} /{" "}
            {attempt.client_reported_max ?? "—"}. This number is not the official mark.
          </p>
        ) : null}
        {message ? <p className="mt-3 text-sm text-emerald-800">{message}</p> : null}
        {error ? (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
      </AdmissionsSectionCard>

      {canEvaluate ? (
        <form data-issm-confirm="save" action={submit} className="space-y-4">
          <input type="hidden" name="institutionId" value={institutionId} />
          <input type="hidden" name="attemptId" value={attempt.id} />
          <input type="hidden" name="applicationId" value={attempt.application_id ?? ""} />
          <input type="hidden" name="deliveryMode" value={attempt.delivery_mode} />

          {attempt.delivery_mode === "HTML" ? (
            <AdmissionsSectionCard title="HTML submission">
              <p className="text-sm text-[var(--issm-muted)]">
                Enter the official marks yourself. Finalizing does not copy the score sent by the page.
              </p>
              {attempt.submission_preview ? (
                <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded border border-[var(--issm-border)] p-3 text-xs">
                  {attempt.submission_preview}
                </pre>
              ) : (
                <p className="mt-3 text-sm">No answer payload was stored.</p>
              )}
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-sm">
                  Official marks
                  <input
                    name="officialScore"
                    type="number"
                    min={0}
                    step="0.01"
                    defaultValue={attempt.draft_score ?? ""}
                    className={`${admissionsControlClassName} mt-1`}
                  />
                </label>
                <label className="text-sm">
                  Maximum marks
                  <input
                    name="officialMax"
                    type="number"
                    min={0}
                    step="0.01"
                    defaultValue={attempt.draft_max_score ?? ""}
                    className={`${admissionsControlClassName} mt-1`}
                  />
                </label>
              </div>
            </AdmissionsSectionCard>
          ) : (
            <div className="space-y-3">
              {attempt.answers.map((answer, index) => {
                const manual = isManualReviewQuestion(answer);
                return (
                  <AdmissionsSectionCard
                    key={answer.question_id}
                    title={`${index + 1}. ${manual ? "Written answer" : "Question"} · ${answer.marks} marks`}
                  >
                    <p className="text-sm">{answer.prompt}</p>
                    <p className="mt-2 text-sm">
                      <span className="text-[var(--issm-muted)]">Submitted: </span>
                      {answerText(answer.answer)}
                    </p>
                    <p className="mt-1 text-sm">
                      <span className="text-[var(--issm-muted)]">Key: </span>
                      {answer.correct_answer.length > 0 ? answerText(answer.correct_answer) : "—"}
                    </p>
                    <p className="mt-1 text-sm">
                      <span className="text-[var(--issm-muted)]">Awarded: </span>
                      {answer.marks_awarded ?? (manual ? "Needs review" : "—")}
                    </p>
                    <label className="mt-3 block text-sm">
                      Marks
                      <input
                        name={`marks:${answer.question_id}`}
                        type="number"
                        min={0}
                        max={answer.marks}
                        step="0.01"
                        defaultValue={answer.proposed_marks ?? (manual ? "" : (answer.marks_awarded ?? ""))}
                        className={`${admissionsControlClassName} mt-1 max-w-xs`}
                      />
                    </label>
                    <label className="mt-3 block text-sm">
                      Note
                      <textarea
                        name={`note:${answer.question_id}`}
                        rows={2}
                        defaultValue={answer.evaluator_note ?? ""}
                        className={`${admissionsControlClassName} mt-1`}
                      />
                    </label>
                  </AdmissionsSectionCard>
                );
              })}
            </div>
          )}

          <AdmissionsSectionCard title="Remarks">
            <textarea
              name="remarks"
              rows={4}
              defaultValue={attempt.evaluator_remarks ?? ""}
              className={admissionsControlClassName}
            />
            {locked ? (
              <label className="mt-3 block text-sm">
                Reason for correction
                <textarea name="reason" rows={3} required minLength={10} className={`${admissionsControlClassName} mt-1`} />
              </label>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {locked ? (
                <Button type="submit" name="intent" value="CORRECT" disabled={pending}>
                  {pending ? "Saving…" : "Save authorized correction"}
                </Button>
              ) : (
                <>
                  <Button type="submit" name="intent" value="DRAFT" variant="outline" disabled={pending}>
                    Save draft
                  </Button>
                  <Button type="submit" name="intent" value="FINALIZE" disabled={pending}>
                    Finalize official score
                  </Button>
                </>
              )}
            </div>
          </AdmissionsSectionCard>
        </form>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          Official marks are visible here. Saving or changing them requires an admissions reviewer.
        </p>
      )}
    </div>
  );
}
