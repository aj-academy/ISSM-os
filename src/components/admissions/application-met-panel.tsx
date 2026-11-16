"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { planMutationToast } from "@/lib/feedback/mutation-toast";
import { Button } from "@/components/ui/button";
import {
  isCounselorOfficialScore,
  staffEvaluationLabel,
} from "@/lib/admissions/assessment-evaluation";
import { AssessmentMonitoringLaunchButton } from "@/components/admissions/assessment-monitoring-modal";
import { AdmissionsField, AdmissionsSectionCard, admissionsControlClassName } from "@/components/admissions/ui";
import {
  MET_ATTEMPT_STATUS_LABELS,
  MET_SHORT_TEXT_WARNING,
  type MetAttemptStaffRow,
  type MetCreateAttemptResult,
  type MetPublishedTestOption,
} from "@/lib/admissions/met-runner";
import { assessmentNoticeKind, staffEmailDeliveryLabel } from "@/lib/admissions/staff-email-status";
import {
  cancelMetAttemptAction,
  sendMetAttemptAction,
} from "@/server/actions/admissions-met-runner";
import type { AdmissionCommunicationJob } from "@/types/admissions";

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

/** datetime-local value (browser time zone) → ISO string, or "" when empty. */
function localToIso(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

export function ApplicationMetPanel({
  applicationId,
  tests,
  attempts,
  emailTemplates,
  notices = [],
  canSend,
  applicationReady,
}: {
  applicationId: string;
  tests: MetPublishedTestOption[];
  attempts: MetAttemptStaffRow[];
  emailTemplates: Array<{ id: string; name: string }>;
  notices?: AdmissionCommunicationJob[];
  canSend: boolean;
  /** False for DRAFT / CANCELLED applications. */
  applicationReady: boolean;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { confirm } = useIssmConfirm();
  const [pending, startTransition] = useTransition();
  const [selectedTestId, setSelectedTestId] = useState(tests[0]?.id ?? "");
  const [sendNow, setSendNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [created, setCreated] = useState<MetCreateAttemptResult | null>(null);
  const [copied, setCopied] = useState(false);

  const selected = tests.find((t) => t.id === selectedTestId) ?? null;
  const hasActive = attempts.some((a) => a.status === "SCHEDULED" || a.status === "IN_PROGRESS");

  const onSend = (formData: FormData) => {
    formData.set("availableFrom", localToIso(formData.get("availableFrom")));
    formData.set("availableUntil", localToIso(formData.get("availableUntil")));
    formData.set("sendNow", sendNow ? "true" : "false");
    setError(null);
    setFieldErrors({});
    setMessage(null);
    setCreated(null);
    setCopied(false);
    startTransition(async () => {
      const result = await sendMetAttemptAction(formData);
      const notice = planMutationToast(result, {
        success: "Changes saved successfully.",
        error: "Unable to save changes. Please try again.",
      });
      toast[notice.tone](notice.message);
      if (result.ok) {
        setCreated(result.result);
        setMessage(result.message);
        router.refresh();
      } else {
        setError(result.message);
        setFieldErrors(result.fieldErrors ?? {});
      }
    });
  };

  const onCancel = async (attemptId: string) => {
    const accepted = await confirm({ action: "UPDATE" });
    if (!accepted) return;
    const formData = new FormData();
    formData.set("attemptId", attemptId);
    formData.set("applicationId", applicationId);
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await cancelMetAttemptAction(formData);
      const notice = planMutationToast(result, {
        success: "Record updated successfully.",
        error: "Unable to save changes. Please try again.",
      });
      toast[notice.tone](notice.message);
      if (result.ok) {
        setMessage(result.message);
        router.refresh();
      } else {
        setError(result.message);
      }
    });
  };

  const copyLink = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.metUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <AdmissionsSectionCard
      title="Online MET"
      description="Send a secure, timed online test link to the applicant. Scores are calculated on the server."
    >
      <div className="space-y-4">
        {error ? (
          <p className="text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        {message && !created ? <p className="text-sm text-emerald-800">{message}</p> : null}

        {created ? (
          <div
            className="space-y-2 rounded border border-emerald-300 bg-emerald-50 p-3 text-sm"
            role="status"
          >
            <p className="font-semibold text-emerald-900">
              MET attempt #{created.attemptNumber} created.
            </p>
            <p className="text-emerald-950">
              This link is shown <strong>only once</strong> and cannot be recovered. Copy it now and
              share it with the applicant.
            </p>
            <label className="block text-xs font-semibold uppercase" htmlFor="met-created-url">
              Applicant test link
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="met-created-url"
                readOnly
                value={created.metUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="h-9 min-w-0 flex-1 rounded border border-[var(--issm-border)] bg-white px-2 font-mono text-xs"
              />
              <Button type="button" size="sm" onClick={copyLink}>
                {copied ? "Copied" : "Copy link"}
              </Button>
            </div>
            <p className="text-xs text-emerald-950">
              Valid until {formatDateTime(created.tokenExpiresAt)}.
            </p>
            <p className="text-xs text-amber-950" role="status">
              {created.email.status === "QUEUED"
                ? "Queued. This is not a delivery receipt."
                : created.email.status === "FAILED"
                  ? "Failed. The invitation was not queued."
                  : created.email.status === "NOT_REQUESTED"
                    ? "Not queued. No email was requested."
                    : "Not queued. No invitation template is active."}{" "}
              {created.email.message}
            </p>
          </div>
        ) : null}

        {!canSend ? (
          <p className="text-sm text-[var(--issm-muted)]">
            You do not have permission to send MET tests.
          </p>
        ) : !applicationReady ? (
          <p className="text-sm text-[var(--issm-muted)]">
            MET can only be sent for submitted, non-cancelled applications.
          </p>
        ) : tests.length === 0 ? (
          <p className="text-sm text-[var(--issm-muted)]">
            No published MET tests. Publish a test in Applications → MET tests first.
          </p>
        ) : (
          <form data-issm-confirm="save" action={onSend} className="grid gap-3 md:grid-cols-2" noValidate>
            <input type="hidden" name="applicationId" value={applicationId} />
            <AdmissionsField id="met-test" label="MET test" required className="md:col-span-2">
              <select
                id="met-test"
                name="metTestId"
                required
                value={selectedTestId}
                onChange={(event) => setSelectedTestId(event.target.value)}
                className={admissionsControlClassName}
              >
                {tests.map((test) => (
                  <option key={test.id} value={test.id}>
                    {test.title} ({test.code}) · {test.duration_minutes} min · {test.question_count} Q
                    {test.has_short_text ? " · ⚠ manual review" : ""}
                  </option>
                ))}
              </select>
            </AdmissionsField>

            {selected?.has_short_text ? (
              <p
                className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 md:col-span-2"
                role="note"
              >
                <strong>Contains SHORT_TEXT questions.</strong> {MET_SHORT_TEXT_WARNING}
              </p>
            ) : null}

            <AdmissionsField
              id="met-from"
              label="Available from"
              help="Optional. Defaults to now."
              error={fieldErrors.availableFrom}
            >
              <input
                id="met-from"
                name="availableFrom"
                type="datetime-local"
                className={admissionsControlClassName}
              />
            </AdmissionsField>
            <AdmissionsField
              id="met-until"
              label="Available until"
              help="Optional. Link expires after this time."
              error={fieldErrors.availableUntil}
            >
              <input
                id="met-until"
                name="availableUntil"
                type="datetime-local"
                className={admissionsControlClassName}
              />
            </AdmissionsField>

            <div className="space-y-2 md:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={sendNow}
                  onChange={(event) => setSendNow(event.target.checked)}
                />
                Also queue a notification email to the applicant
              </label>
              {sendNow ? (
                <AdmissionsField
                  id="met-template"
                  label="Email template"
                  help="Leave on automatic to use an active EMAIL template named MET / Assessment. Templates cannot embed the secret link — share the link shown after creation."
                >
                  <select
                    id="met-template"
                    name="templateId"
                    defaultValue=""
                    className={admissionsControlClassName}
                  >
                    <option value="">Automatic (MET / Assessment template)</option>
                    {emailTemplates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </AdmissionsField>
              ) : null}
            </div>

            {hasActive ? (
              <p className="text-xs text-amber-900 md:col-span-2">
                An active attempt exists. Cancel it below before sending a new one.
              </p>
            ) : null}

            <div className="md:col-span-2">
              <Button type="submit" disabled={pending || !selectedTestId}>
                {pending ? "Sending…" : "Send MET"}
              </Button>
            </div>
          </form>
        )}

        <AssessmentNotices jobs={notices} />

        <div>
          <h3 className="mb-2 text-sm font-semibold">MET attempts</h3>
          {attempts.length === 0 ? (
            <p className="text-sm text-[var(--issm-muted)]">No MET attempts yet.</p>
          ) : (
            <ul className="space-y-2">
              {attempts.map((attempt) => (
                <li
                  key={attempt.id}
                  className="rounded border border-[var(--issm-border)] p-3 text-sm"
                >
                  <p className="font-medium">
                    {attempt.test_title ?? "MET test"} · Attempt {attempt.attempt_number} ·{" "}
                    {MET_ATTEMPT_STATUS_LABELS[attempt.status]}
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    Window {formatDateTime(attempt.available_from)} →{" "}
                    {formatDateTime(attempt.available_until)} · Link expires{" "}
                    {formatDateTime(attempt.token_expires_at)}
                  </p>
                  {attempt.started_at ? (
                    <p className="text-xs text-[var(--issm-muted)]">
                      Started {formatDateTime(attempt.started_at)}
                      {attempt.submitted_at
                        ? ` · Submitted ${formatDateTime(attempt.submitted_at)}${attempt.auto_submitted ? " (auto)" : ""}`
                        : ""}
                    </p>
                  ) : null}
                  {isCounselorOfficialScore(attempt) ? (
                    <p className="mt-1">
                      {attempt.test_title ?? "Assessment"} · Official score {attempt.score ?? "—"} /{" "}
                      {attempt.max_score ?? "—"} · {attempt.percentage ?? "—"}% ·{" "}
                      {staffEvaluationLabel(attempt.evaluation_status)} ·{" "}
                      <strong>{attempt.result}</strong>
                    </p>
                  ) : null}
                  {attempt.status === "PENDING_REVIEW" ||
                  attempt.score_verification === "UNVERIFIED" ||
                  attempt.score_verification === "PENDING_REVIEW" ? (
                    <p className="mt-1 text-amber-900">
                      {attempt.score_verification === "UNVERIFIED"
                        ? `Unverified client score ${attempt.client_reported_score ?? "—"} / ${attempt.client_reported_max ?? "—"}. ${staffEvaluationLabel(attempt.evaluation_status)}. This is not an official result.`
                        : `Pending evaluation. Maximum ${attempt.max_score ?? "—"}. Not an official result yet.`}
                    </p>
                  ) : null}
                  {attempt.monitoring_events > 0 ? (
                    <p className="mt-1 text-xs text-amber-900">
                      Monitoring warnings: {attempt.monitoring_events}. These do not change the result.
                    </p>
                  ) : null}
                  {attempt.evaluator_remarks ? (
                    <p className="mt-1 text-xs">Evaluator remarks: {attempt.evaluator_remarks}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {attempt.status === "SUBMITTED" || attempt.status === "PENDING_REVIEW" ? (
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/admissions/assessments/attempts/${attempt.id}`}>
                          View Assessment
                        </Link>
                      </Button>
                    ) : null}
                    <AssessmentMonitoringLaunchButton
                      attemptId={attempt.id}
                      label="Monitoring Summary"
                    />
                  </div>
                  {canSend && (attempt.status === "SCHEDULED" || attempt.status === "IN_PROGRESS") ? (
                    <div className="mt-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => onCancel(attempt.id)}
                      >
                        Cancel attempt
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </AdmissionsSectionCard>
  );
}

function AssessmentNotices({ jobs }: { jobs: AdmissionCommunicationJob[] }) {
  const notices = jobs.flatMap((job) => {
    const kind = assessmentNoticeKind(job);
    return kind ? [{ job, kind }] : [];
  });
  if (notices.length === 0) return null;
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Student notifications</h3>
      <ul className="space-y-2">
        {notices.map(({ job, kind }) => {
          const label = staffEmailDeliveryLabel({
            status: job.status,
            providerMessageId: job.provider_message_id,
          });
          return (
            <li key={job.id} className="rounded border border-[var(--issm-border)] px-3 py-2 text-sm">
              <p className="m-0 font-medium">
                {kind} · {label}
              </p>
              <p className="m-0 text-xs text-[var(--issm-muted)]">
                {job.recipient_address_redacted ?? "Applicant"} · {formatDateTime(job.created_at)}
              </p>
              {label === "Failed" && job.last_error_category ? (
                <p className="m-0 text-xs text-red-700">{job.last_error_category}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
