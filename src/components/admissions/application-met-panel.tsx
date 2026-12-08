"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useMemo, useState, useTransition } from "react";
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
  formatMetPublishedTestLabel,
  metAttemptIsActive,
  pickBestOfficialMetAttempt,
  pickLatestMetAttempt,
  type MetAttemptStaffRow,
  type MetCreateAttemptResult,
  type MetPublishedTestOption,
} from "@/lib/admissions/met-runner";
import { assessmentNoticeKind, staffEmailDeliveryLabel } from "@/lib/admissions/staff-email-status";
import {
  cancelMetAttemptAction,
  copyMetAttemptLinkAction,
  rescheduleMetAttemptAction,
  sendMetAttemptAction,
} from "@/server/actions/admissions-met-runner";
import type { AdmissionCommunicationJob } from "@/types/admissions";

const IST_HINT = "Times use your browser clock. Institution operations use Asia/Kolkata.";

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

/** datetime-local value (browser time zone) → ISO string, or "" when empty. */
function localToIso(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function toDatetimeLocalValue(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function officialScoreLine(attempt: MetAttemptStaffRow) {
  if (!isCounselorOfficialScore(attempt)) return null;
  return `${attempt.score ?? "—"} / ${attempt.max_score ?? "—"} · ${attempt.percentage ?? "—"}% · ${attempt.result ?? "—"}`;
}

export function ApplicationMetPanel({
  applicationId,
  tests,
  attempts,
  emailTemplates,
  notices = [],
  canSend,
  applicationReady,
  applicantLabel,
  onRefresh,
}: {
  applicationId: string;
  tests: MetPublishedTestOption[];
  attempts: MetAttemptStaffRow[];
  emailTemplates: Array<{ id: string; name: string }>;
  notices?: AdmissionCommunicationJob[];
  canSend: boolean;
  /** False for DRAFT / CANCELLED applications. */
  applicationReady: boolean;
  /** Compact identity line for drawer/header context. */
  applicantLabel?: string;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { confirm } = useIssmConfirm();
  const [pending, startTransition] = useTransition();
  const [selectedTestId, setSelectedTestId] = useState(tests[0]?.id ?? "");
  const [sendNow, setSendNow] = useState(false);
  const [cancelAndReplace, setCancelAndReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [created, setCreated] = useState<MetCreateAttemptResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [submitLock, setSubmitLock] = useState(false);

  const selected = tests.find((t) => t.id === selectedTestId) ?? null;
  const latest = useMemo(() => pickLatestMetAttempt(attempts), [attempts]);
  const best = useMemo(() => pickBestOfficialMetAttempt(attempts), [attempts]);
  const active = attempts.find((a) => metAttemptIsActive(a.status)) ?? null;
  const completedCount = attempts.filter(
    (a) => a.status === "SUBMITTED" || a.status === "PENDING_REVIEW",
  ).length;
  const usedAttempts = attempts.filter((a) => a.status !== "CANCELLED").length;
  const needsRetestReason =
    Boolean(selected) && usedAttempts >= Number(selected?.attempts_allowed ?? 1);

  const refresh = onRefresh ?? (() => router.refresh());

  const onSend = (formData: FormData) => {
    if (submitLock || pending) return;
    formData.set("availableFrom", localToIso(formData.get("availableFrom")));
    formData.set("availableUntil", localToIso(formData.get("availableUntil")));
    formData.set("sendNow", sendNow ? "true" : "false");
    formData.set("cancelActiveFirst", cancelAndReplace && active ? "true" : "false");
    setError(null);
    setFieldErrors({});
    setMessage(null);
    setCreated(null);
    setCopied(false);
    setSubmitLock(true);
    startTransition(async () => {
      try {
        const result = await sendMetAttemptAction(formData);
        const notice = planMutationToast(result, {
          success: "MET attempt created.",
          error: "Unable to create the MET attempt.",
        });
        toast[notice.tone](notice.message);
        if (result.ok) {
          setCreated(result.result);
          setMessage(result.message);
          setCancelAndReplace(false);
          refresh();
        } else {
          setError(result.message);
          setFieldErrors(result.fieldErrors ?? {});
        }
      } finally {
        setSubmitLock(false);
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
        success: "MET attempt cancelled.",
        error: "Unable to cancel the attempt.",
      });
      toast[notice.tone](notice.message);
      if (result.ok) {
        setMessage(result.message);
        refresh();
      } else {
        setError(result.message);
      }
    });
  };

  const onRemint = (attemptId: string) => {
    const formData = new FormData();
    formData.set("attemptId", attemptId);
    formData.set("applicationId", applicationId);
    setError(null);
    setMessage(null);
    setCreated(null);
    setCopied(false);
    startTransition(async () => {
      const result = await copyMetAttemptLinkAction(formData);
      const notice = planMutationToast(result, {
        success: "Secure link ready.",
        error: "Unable to issue a replacement link.",
      });
      toast[notice.tone](notice.message);
      if (result.ok) {
        setCreated({
          attemptId,
          attemptNumber: attempts.find((a) => a.id === attemptId)?.attempt_number ?? 0,
          metUrl: result.metUrl,
          tokenExpiresAt: result.tokenExpiresAt,
          availableFrom: null,
          availableUntil: null,
          email: {
            status: "NOT_REQUESTED",
            message: "Link reminted. Email was not re-queued.",
          },
        });
        setMessage(result.message);
        refresh();
      } else {
        setError(result.message);
      }
    });
  };

  const onReschedule = (formData: FormData) => {
    if (!rescheduleId || submitLock || pending) return;
    formData.set("attemptId", rescheduleId);
    formData.set("applicationId", applicationId);
    formData.set("availableFrom", localToIso(formData.get("availableFrom")));
    formData.set("availableUntil", localToIso(formData.get("availableUntil")));
    setError(null);
    setFieldErrors({});
    setSubmitLock(true);
    startTransition(async () => {
      try {
        const result = await rescheduleMetAttemptAction(formData);
        const notice = planMutationToast(result, {
          success: "Attempt rescheduled.",
          error: "Unable to reschedule.",
        });
        toast[notice.tone](notice.message);
        if (result.ok) {
          setMessage(result.message);
          setRescheduleId(null);
          refresh();
        } else {
          setError(result.message);
          setFieldErrors(result.fieldErrors ?? {});
        }
      } finally {
        setSubmitLock(false);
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

  const primaryMode = active
    ? "active"
    : needsRetestReason
      ? "retest"
      : attempts.length > 0
        ? "another"
        : "first";

  return (
    <AdmissionsSectionCard
      title="Online MET"
      description="Schedule secure attempts, review server-scored results, and keep full attempt history."
    >
      <div className="space-y-3">
        {applicantLabel ? (
          <p className="m-0 rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2 text-sm">
            {applicantLabel}
          </p>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-3">
          <SummaryStat
            label="Latest"
            value={
              latest && isCounselorOfficialScore(latest)
                ? officialScoreLine(latest) ?? MET_ATTEMPT_STATUS_LABELS[latest.status]
                : latest
                  ? MET_ATTEMPT_STATUS_LABELS[latest.status]
                  : "No attempt"
            }
          />
          <SummaryStat
            label="Best official"
            value={best ? officialScoreLine(best) ?? "—" : "—"}
          />
          <SummaryStat
            label="Attempts"
            value={`${completedCount} completed · ${attempts.length} total`}
          />
        </div>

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
            <p className="m-0 font-semibold text-emerald-900">
              Secure link for attempt #{created.attemptNumber || "—"} (shown once)
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                readOnly
                value={created.metUrl}
                onFocus={(event) => event.currentTarget.select()}
                aria-label="Applicant test link"
                className="h-9 min-w-0 flex-1 rounded border border-[var(--issm-border)] bg-white px-2 font-mono text-xs"
              />
              <Button type="button" size="sm" onClick={copyLink}>
                {copied ? "Copied" : "Copy link"}
              </Button>
            </div>
            <p className="m-0 text-xs text-emerald-950">
              Valid until {formatDateTime(created.tokenExpiresAt)}.{" "}
              {created.email.status === "QUEUED"
                ? "Email queued — not a delivery receipt."
                : created.email.status === "FAILED"
                  ? "Email failed to queue. Share the link manually."
                  : created.email.status === "NOT_REQUESTED"
                    ? "No email queued."
                    : "No invitation template available."}{" "}
              {created.email.message}
            </p>
          </div>
        ) : null}

        {active ? (
          <div className="rounded-lg border border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)]/40 px-3 py-2.5 text-sm">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Current attempt
            </p>
            <p className="m-0 mt-0.5 font-semibold">
              {active.test_title ?? "MET"} · Attempt {active.attempt_number} ·{" "}
              {MET_ATTEMPT_STATUS_LABELS[active.status]}
            </p>
            <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
              Window {formatDateTime(active.available_from)} → {formatDateTime(active.available_until)}{" "}
              · Link expires {formatDateTime(active.token_expires_at)}
            </p>
            {canSend ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {active.status === "SCHEDULED" ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        setRescheduleId((id) => (id === active.id ? null : active.id))
                      }
                    >
                      Reschedule
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => onRemint(active.id)}
                    >
                      New secure link
                    </Button>
                  </>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => onCancel(active.id)}
                >
                  Cancel attempt
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {rescheduleId && active?.id === rescheduleId ? (
          <form action={onReschedule} className="grid gap-2 rounded border border-[var(--issm-line)] p-3 sm:grid-cols-2">
            <p className="m-0 text-sm font-semibold sm:col-span-2">Reschedule attempt #{active.attempt_number}</p>
            <AdmissionsField id="met-reschedule-from" label="Available from" error={fieldErrors.availableFrom}>
              <input
                id="met-reschedule-from"
                name="availableFrom"
                type="datetime-local"
                defaultValue={toDatetimeLocalValue(active.available_from)}
                className={admissionsControlClassName}
              />
            </AdmissionsField>
            <AdmissionsField id="met-reschedule-until" label="Available until" error={fieldErrors.availableUntil}>
              <input
                id="met-reschedule-until"
                name="availableUntil"
                type="datetime-local"
                defaultValue={toDatetimeLocalValue(active.available_until)}
                className={admissionsControlClassName}
              />
            </AdmissionsField>
            <p className="m-0 text-[11px] text-[var(--issm-muted)] sm:col-span-2">{IST_HINT}</p>
            <AdmissionsField
              id="met-reschedule-reason"
              label="Reason (optional)"
              className="sm:col-span-2"
              error={fieldErrors.retestReason}
            >
              <input
                id="met-reschedule-reason"
                name="retestReason"
                maxLength={1000}
                className={admissionsControlClassName}
                placeholder="Why the window is changing"
              />
            </AdmissionsField>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" size="sm" disabled={pending || submitLock} loading={pending} loadingLabel="Saving…">
                Save schedule
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setRescheduleId(null)}>
                Close
              </Button>
            </div>
          </form>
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
          <form
            data-issm-confirm="save"
            action={onSend}
            className="grid gap-2 rounded-lg border border-[var(--issm-line)] p-3 sm:grid-cols-2"
            noValidate
          >
            <input type="hidden" name="applicationId" value={applicationId} />
            <p className="m-0 text-sm font-semibold sm:col-span-2">
              {primaryMode === "active"
                ? "Schedule another attempt"
                : primaryMode === "retest"
                  ? "Authorised retest"
                  : primaryMode === "another"
                    ? "Schedule next attempt"
                    : "Schedule first attempt"}
            </p>
            <AdmissionsField id="met-test" label="Assessment" required className="sm:col-span-2">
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
                    {formatMetPublishedTestLabel(test)}
                  </option>
                ))}
              </select>
            </AdmissionsField>

            {selected?.has_short_text ? (
              <p
                className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 sm:col-span-2"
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
            <p className="m-0 text-[11px] text-[var(--issm-muted)] sm:col-span-2">{IST_HINT}</p>

            {(needsRetestReason || primaryMode === "retest" || primaryMode === "another") && (
              <AdmissionsField
                id="met-retest-reason"
                label={needsRetestReason ? "Retest reason (required)" : "Retest reason (optional)"}
                className="sm:col-span-2"
                error={fieldErrors.retestReason}
                required={needsRetestReason}
              >
                <textarea
                  id="met-retest-reason"
                  name="retestReason"
                  rows={2}
                  minLength={needsRetestReason ? 10 : undefined}
                  maxLength={1000}
                  required={needsRetestReason}
                  className={admissionsControlClassName}
                  placeholder="Why this additional attempt is authorised"
                />
              </AdmissionsField>
            )}

            <div className="space-y-2 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={sendNow}
                  onChange={(event) => setSendNow(event.target.checked)}
                />
                Also queue a notification email (not proof of delivery)
              </label>
              {sendNow ? (
                <AdmissionsField
                  id="met-template"
                  label="Email template"
                  help="Templates cannot embed the secret link — share the one-time link shown after creation."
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
              {active ? (
                <label className="flex items-start gap-2 text-sm text-amber-950">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={cancelAndReplace}
                    onChange={(event) => setCancelAndReplace(event.target.checked)}
                  />
                  <span>
                    Cancel &amp; replace the active attempt first. Prefer Reschedule when only the
                    window should change.
                  </span>
                </label>
              ) : null}
            </div>

            <div className="sm:col-span-2">
              <Button
                type="submit"
                disabled={pending || submitLock || !selectedTestId || (Boolean(active) && !cancelAndReplace)}
              >
                {pending || submitLock
                  ? "Working…"
                  : sendNow
                    ? "Create attempt & queue email"
                    : "Generate secure link"}
              </Button>
            </div>
          </form>
        )}

        {latest && isCounselorOfficialScore(latest) ? (
          <div className="rounded-lg border border-[var(--issm-line)] px-3 py-2.5 text-sm">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Results · next step
            </p>
            <p className="m-0 mt-1 font-semibold">
              Attempt {latest.attempt_number}: {officialScoreLine(latest)}
            </p>
            <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
              Submitted {formatDateTime(latest.submitted_at)}. R1 progression is unchanged until an
              authorised officer confirms it. Counsellor assignment stays a separate authorised action.
            </p>
            <div className="mt-2">
              <Button asChild size="sm" variant="outline">
                <Link href={`/admissions/assessments/attempts/${latest.id}`}>View attempt detail</Link>
              </Button>
            </div>
          </div>
        ) : null}

        <div>
          <button
            type="button"
            className="text-sm font-semibold text-[var(--issm-navy)] underline"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((value) => !value)}
          >
            {historyOpen ? "Hide" : "Show"} attempt history ({attempts.length})
          </button>
          {historyOpen ? (
            attempts.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--issm-muted)]">No MET attempts yet.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {attempts.map((attempt) => (
                  <li
                    key={attempt.id}
                    className="rounded border border-[var(--issm-border)] p-3 text-sm"
                  >
                    <p className="m-0 font-medium">
                      {attempt.test_title ?? "MET test"} · Attempt {attempt.attempt_number} ·{" "}
                      {MET_ATTEMPT_STATUS_LABELS[attempt.status]}
                    </p>
                    <p className="m-0 text-xs text-[var(--issm-muted)]">
                      Window {formatDateTime(attempt.available_from)} →{" "}
                      {formatDateTime(attempt.available_until)}
                      {attempt.submitted_at
                        ? ` · Submitted ${formatDateTime(attempt.submitted_at)}${attempt.auto_submitted ? " (auto)" : ""}`
                        : ""}
                    </p>
                    {isCounselorOfficialScore(attempt) ? (
                      <p className="mt-1 m-0">
                        Official score {attempt.score ?? "—"} / {attempt.max_score ?? "—"} ·{" "}
                        {attempt.percentage ?? "—"}% · {staffEvaluationLabel(attempt.evaluation_status)}{" "}
                        · <strong>{attempt.result}</strong>
                      </p>
                    ) : null}
                    {attempt.status === "PENDING_REVIEW" ||
                    attempt.score_verification === "UNVERIFIED" ||
                    attempt.score_verification === "PENDING_REVIEW" ? (
                      <p className="mt-1 m-0 text-amber-900">
                        {attempt.score_verification === "UNVERIFIED"
                          ? `Unverified client score ${attempt.client_reported_score ?? "—"} / ${attempt.client_reported_max ?? "—"}. Not an official result.`
                          : `Pending evaluation. Maximum ${attempt.max_score ?? "—"}. Not an official result yet.`}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {attempt.status === "SUBMITTED" || attempt.status === "PENDING_REVIEW" ? (
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/admissions/assessments/attempts/${attempt.id}`}>
                            View Assessment
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>

        <div>
          <button
            type="button"
            className="text-sm font-semibold text-[var(--issm-navy)] underline"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((value) => !value)}
          >
            {advancedOpen ? "Hide" : "Show"} monitoring &amp; notifications
          </button>
          {advancedOpen ? (
            <div className="mt-2 space-y-3">
              <AssessmentNotices jobs={notices} />
              {attempts.some((a) => a.monitoring_events > 0) ? (
                <ul className="space-y-2">
                  {attempts
                    .filter((a) => a.monitoring_events > 0)
                    .map((attempt) => (
                      <li key={`mon-${attempt.id}`} className="text-sm">
                        Attempt {attempt.attempt_number}: {attempt.monitoring_events} monitoring
                        warning(s). These do not change the result.{" "}
                        <AssessmentMonitoringLaunchButton
                          attemptId={attempt.id}
                          label="Monitoring Summary"
                        />
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--issm-muted)]">No monitoring warnings recorded.</p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </AdmissionsSectionCard>
  );
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-[var(--issm-line)] px-2.5 py-2">
      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-0.5 text-sm font-semibold text-[var(--issm-ink)]">{value}</p>
    </div>
  );
}

function AssessmentNotices({ jobs }: { jobs: AdmissionCommunicationJob[] }) {
  const notices = jobs.flatMap((job) => {
    const kind = assessmentNoticeKind(job);
    return kind ? [{ job, kind }] : [];
  });
  if (notices.length === 0) {
    return <p className="text-sm text-[var(--issm-muted)]">No student email notices for this application.</p>;
  }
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
