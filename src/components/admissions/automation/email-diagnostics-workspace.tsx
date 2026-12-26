"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useActionState, useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  type AdmissionsStatusTone,
} from "@/components/admissions/ui";
import { AutomationStatusGlossary } from "@/components/admissions/automation/automation-shell";
import {
  queueEmailDiagnosticAction,
  type QueueEmailDiagnosticActionResult,
} from "@/server/actions/admissions-communications";
import type { EmailDiagnosticsStatus } from "@/server/services/admissions/communications/email-diagnostics";
import type { AdmissionCommunicationJob } from "@/types/admissions";
import { staffDeliveryErrorText } from "@/lib/admissions/staff-delivery-error";

function newOperationKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "00000000-0000-4000-8000-000000000000";
}

function toneForJobStatus(status: string): AdmissionsStatusTone {
  switch (status) {
    case "SENT":
    case "DELIVERED":
    case "READ":
      return "success";
    case "FAILED":
      return "danger";
    case "PENDING":
    case "PROCESSING":
      return "info";
    default:
      return "neutral";
  }
}

function statusMeaning(status: string) {
  switch (status) {
    case "PENDING":
      return "Queued — waiting to send";
    case "PROCESSING":
      return "Sending now";
    case "SENT":
      return "Email service accepted the message (not mailbox proof)";
    case "FAILED":
      return "Send failed — see error details";
    case "DELIVERED":
      return "Delivery evidence recorded";
    default:
      return "Status details unavailable";
  }
}

function formatWhen(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

function CopyJobId({ jobId }: { jobId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-7 px-2 text-[11px]"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(jobId);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          /* ignore */
        }
      }}
    >
      {copied ? "Copied" : "Copy ID"}
    </Button>
  );
}

function JobSummary({ job }: { job: AdmissionCommunicationJob }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Status
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <AdmissionsStatusBadge label={job.status} tone={toneForJobStatus(job.status)} />
        </div>
        <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">{statusMeaning(job.status)}</p>
      </div>
      <div>
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Send attempts
        </p>
        <p className="m-0 mt-1 text-sm font-semibold tabular-nums text-[var(--issm-ink)]">
          {job.attempt_count}
          {typeof job.max_attempts === "number" ? ` of ${job.max_attempts} allowed` : ""}
        </p>
      </div>
      <div>
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Created
        </p>
        <p className="m-0 mt-1 text-sm text-[var(--issm-ink)]">{formatWhen(job.created_at)}</p>
      </div>
      <div>
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Sent at
        </p>
        <p className="m-0 mt-1 text-sm text-[var(--issm-ink)]">{formatWhen(job.sent_at)}</p>
      </div>
      <div className="sm:col-span-2">
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Job ID
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <code className="rounded bg-[var(--issm-surface-muted)] px-1.5 py-0.5 text-[11px]">
            {job.id}
          </code>
          <CopyJobId jobId={job.id} />
        </div>
      </div>
      <div className="sm:col-span-2">
        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Recipient
        </p>
        <p className="m-0 mt-1 text-sm text-[var(--issm-ink)]">
          {job.recipient_address_redacted ?? job.recipient_key}
        </p>
      </div>
      {job.last_error_category ? (
        <div className="sm:col-span-2 lg:col-span-4">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Error
          </p>
          <p className="m-0 mt-1 text-sm text-[var(--issm-danger)]">
            {staffDeliveryErrorText(job.last_error_category, job.last_error_message)}
          </p>
        </div>
      ) : null}
      {job.provider_message_id ? (
        <div className="sm:col-span-2 lg:col-span-4">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Provider reference
          </p>
          <p className="m-0 mt-1 break-all text-[12px] text-[var(--issm-ink)]">
            {job.provider_message_id}
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function EmailDiagnosticsWorkspace({
  status,
  canManage,
}: {
  status: EmailDiagnosticsStatus;
  canManage: boolean;
}) {
  const router = useRouter();
  const confirmId = useId();
  const previewId = useId();
  const recipientSelectId = useId();
  const [operationKey] = useState(() => newOperationKey());
  const recipientEntries =
    status.approvedRecipientEntries?.length > 0
      ? status.approvedRecipientEntries
      : status.approvedRecipients.map((email) => ({
          email,
          label: email,
          mailboxKind: "other" as const,
        }));
  const defaultRecipient = recipientEntries[0]?.email ?? "";
  const [recipientEmail, setRecipientEmail] = useState(defaultRecipient);
  const [confirmSend, setConfirmSend] = useState(false);
  const [showAnother, setShowAnother] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const selectedEntry =
    recipientEntries.find((e) => e.email === recipientEmail) ?? recipientEntries[0];

  const providerLabel = useMemo(() => {
    if (status.providerKind === "smtp") return "SMTP";
    if (status.providerKind === "resend") return "Resend";
    if (status.providerKind === "invalid") return "Invalid";
    return String(status.providerKind);
  }, [status.providerKind]);

  const configReady = status.outboundConfigured && status.templateActive && Boolean(status.templateId);
  const last = status.lastJob;
  const inFlight = last?.status === "PENDING" || last?.status === "PROCESSING";
  const recentCompleted =
    last && (last.status === "SENT" || last.status === "FAILED" || last.status === "SKIPPED");

  const [result, action, pending] = useActionState(
    async (
      _prev: QueueEmailDiagnosticActionResult | null,
      formData: FormData,
    ): Promise<QueueEmailDiagnosticActionResult> => {
      const next = await queueEmailDiagnosticAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );
  useActionResultToast(result, {
    partial: Boolean(result?.ok && result.duplicate),
  });

  const sendEnabled =
    canManage &&
    configReady &&
    confirmSend &&
    Boolean(selectedEntry?.email) &&
    !inFlight &&
    (!recentCompleted || showAnother);

  return (
    <div className="space-y-5">
      <AdmissionsSectionCard
        title="Readiness"
        description="Checks outbound setup only. Secrets stay hidden."
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={() => startRefresh(() => router.refresh())}
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </Button>
        }
      >
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Email service
            </dt>
            <dd className="m-0 mt-1 text-sm font-semibold text-[var(--issm-ink)]">{providerLabel}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Configuration
            </dt>
            <dd className="m-0 mt-1">
              <AdmissionsStatusBadge
                label={configReady ? "Ready" : "Incomplete"}
                tone={configReady ? "success" : "warning"}
              />
            </dd>
            <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
              Outbound {status.outboundConfigured ? "ready" : "not ready"} · credentials{" "}
              {status.smtpConfigured ? "set" : "missing"} · template{" "}
              {status.templateActive ? "active" : "inactive"}
            </p>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Last test
            </dt>
            <dd className="m-0 mt-1">
              {last ? (
                <AdmissionsStatusBadge label={last.status} tone={toneForJobStatus(last.status)} />
              ) : (
                <span className="text-sm text-[var(--issm-muted)]">None yet</span>
              )}
            </dd>
            <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
              {last ? formatWhen(last.updated_at ?? last.created_at) : "—"}
            </p>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Hourly send limit
            </dt>
            <dd className="m-0 mt-1 text-sm font-semibold text-[var(--issm-ink)]">
              {status.rateLimitPerHour} per hour
            </dd>
          </div>
        </dl>
        <div className="mt-3 border-t border-[var(--issm-line)] pt-3">
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Approved recipients
          </p>
          <ul className="m-0 mt-2 flex flex-wrap gap-2 p-0">
            {recipientEntries.map((entry) => (
              <li key={entry.email} className="list-none">
                <span className="inline-flex items-center rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] px-2.5 py-1 text-[12px] font-medium text-[var(--issm-ink)]">
                  {entry.label}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-3 border-t border-[var(--issm-line)] pt-3">
          <AutomationStatusGlossary />
        </div>
      </AdmissionsSectionCard>

      <div className="grid gap-4 lg:grid-cols-5">
        <AdmissionsSectionCard
          className="lg:col-span-3"
          title="Approved message"
          description="Fixed test message. Destination must be an approved Internal ISSM or Gmail QA mailbox."
        >
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Approved destinations
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--issm-ink)]">
                {recipientEntries.map((e) => e.label).join(" · ") || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Template
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--issm-ink)]">
                Live email QA
                {status.templateActive ? " · active" : " · inactive"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                Subject
              </dt>
              <dd className="m-0 mt-1 text-sm text-[var(--issm-ink)]">
                {status.previewSubject ?? "—"}
              </dd>
            </div>
          </dl>
          <div className="mt-3">
            <button
              type="button"
              id={previewId}
              className="text-[12px] font-semibold text-[var(--issm-primary)] underline-offset-2 hover:underline"
              aria-expanded={previewOpen}
              onClick={() => setPreviewOpen((v) => !v)}
            >
              {previewOpen ? "Hide message body" : "Show message body"}
            </button>
            {previewOpen ? (
              <pre
                aria-labelledby={previewId}
                className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-[var(--issm-surface-muted)] p-3 text-[12px] leading-relaxed text-[var(--issm-ink)]"
              >
                {status.previewBody ?? "—"}
              </pre>
            ) : null}
          </div>
          <p className="mt-3 text-[12px] text-[var(--issm-muted)]" role="note">
            SENT means the email service accepted the message — not mailbox proof. Confirm Inbox or
            Spam separately for receipt.
          </p>
        </AdmissionsSectionCard>

        <AdmissionsSectionCard
          className="lg:col-span-2"
          title="Test workflow"
          description="One approved send per confirmed action."
        >
          <ol className="m-0 list-decimal space-y-1.5 pl-4 text-[12px] text-[var(--issm-ink)]">
            <li className={configReady ? "text-[var(--issm-green)]" : undefined}>
              Check configuration {configReady ? "✓" : ""}
            </li>
            <li>Review approved message</li>
            <li>Select recipient and confirm</li>
            <li>Queue one test (single send attempt)</li>
            <li>Track job below</li>
            <li>Confirm mailbox receipt offline</li>
          </ol>
        </AdmissionsSectionCard>
      </div>

      {last ? (
        <AdmissionsSectionCard
          title="Latest diagnostic job"
          description={inFlight ? "An active job is in progress — do not queue another." : undefined}
          count={<AdmissionsStatusBadge label={last.status} tone={toneForJobStatus(last.status)} />}
        >
          <JobSummary job={last} />
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard
        title="Send diagnostic email"
        description={
          inFlight
            ? "Sending is paused while the current job is PENDING or PROCESSING."
            : recentCompleted && !showAnother
              ? "A diagnostic job already exists. Another send is a separate authorized action."
              : "Creates one diagnostic job with a single send attempt. No automatic retries."
        }
      >
        {!canManage ? (
          <p className="m-0 text-sm text-[var(--issm-danger)]">
            Only Admissions Admin / Manager can send diagnostics.
          </p>
        ) : inFlight ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            Wait for the latest job to finish, then refresh. Another send is not offered while a job
            is in progress.
          </p>
        ) : recentCompleted && !showAnother ? (
          <div className="space-y-3">
            <p className="m-0 text-sm text-[var(--issm-ink)]">
              Latest result: <strong>{last?.status}</strong>. Confirm mailbox receipt for the
              selected destination before considering another test. Subject:{" "}
              <strong>{status.previewSubject ?? "ISSM email QA"}</strong>.
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => setShowAnother(true)}>
              Prepare another authorized test
            </Button>
          </div>
        ) : (
          <form data-issm-confirm="save" action={action} className="space-y-3">
            <input type="hidden" name="operationKey" value={operationKey} />
            <div>
              <label
                className="block text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]"
                htmlFor={recipientSelectId}
              >
                Recipient
              </label>
              <select
                id={recipientSelectId}
                name="recipientEmail"
                className="mt-1 w-full max-w-md rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-sm text-[var(--issm-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--issm-brand)]"
                value={recipientEmail}
                onChange={(e) => {
                  setRecipientEmail(e.target.value);
                  setConfirmSend(false);
                }}
                required
                aria-describedby={`${recipientSelectId}-hint`}
              >
                {recipientEntries.map((entry) => (
                  <option key={entry.email} value={entry.email}>
                    {entry.label}
                  </option>
                ))}
              </select>
              <p
                id={`${recipientSelectId}-hint`}
                className="m-0 mt-1.5 text-[12px] text-[var(--issm-muted)]"
              >
                {selectedEntry
                  ? `Sends only to the approved “${selectedEntry.label}” mailbox. Each send creates a separate job.`
                  : "No approved recipients configured."}
              </p>
            </div>
            <label className="flex max-w-2xl items-start gap-2 text-sm" htmlFor={confirmId}>
              <input
                id={confirmId}
                type="checkbox"
                className="mt-1"
                checked={confirmSend}
                onChange={(e) => setConfirmSend(e.target.checked)}
              />
              <span>
                I confirm this queues one diagnostic email to{" "}
                <strong>{selectedEntry?.label ?? "the selected approved address"}</strong> and does
                not contact applicants.
              </span>
            </label>
            <input type="hidden" name="confirmSend" value={confirmSend ? "true" : "false"} />
            <Button type="submit" size="sm" disabled={!sendEnabled || pending} loading={pending} loadingLabel="Queuing…">
              Send test email
            </Button>
            {!configReady ? (
              <p className="m-0 text-sm text-[var(--issm-amber)]" role="status">
                Configuration is incomplete — finish email service and template setup before sending.
              </p>
            ) : null}
            {result?.ok ? (
              <p className="m-0 text-sm text-[var(--issm-green)]" role="status">
                {result.message} Job ID: {result.jobId}
                {result.duplicate ? " (already recorded — no duplicate send)" : ""}
              </p>
            ) : null}
            {result && !result.ok ? (
              <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">
                {result.message}
              </p>
            ) : null}
          </form>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Diagnostic history"
        description="Newest first. Read-only — no retries from this page."
      >
        {status.recentJobs.length === 0 ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">No diagnostic jobs yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-[10px] uppercase text-[var(--issm-muted)]">
                  <th className="py-2 pr-3 font-semibold">When</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Attempts</th>
                  <th className="py-2 pr-3 font-semibold">Recipient</th>
                  <th className="py-2 font-semibold">Job</th>
                </tr>
              </thead>
              <tbody>
                {status.recentJobs.map((job) => (
                  <tr key={job.id} className="border-b border-[var(--issm-line)]/70 align-top">
                    <td className="py-2 pr-3 text-[12px]">{formatWhen(job.created_at)}</td>
                    <td className="py-2 pr-3">
                      <AdmissionsStatusBadge
                        label={job.status}
                        tone={toneForJobStatus(job.status)}
                      />
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
                      {job.attempt_count}
                      {typeof job.max_attempts === "number" ? `/${job.max_attempts}` : ""}
                    </td>
                    <td className="py-2 pr-3 text-[12px]">
                      {job.recipient_address_redacted ?? job.recipient_key}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="text-[10px]">{job.id.slice(0, 8)}…</code>
                        <CopyJobId jobId={job.id} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
