"use client";

import { useActionState, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  queueEmailDiagnosticAction,
  type QueueEmailDiagnosticActionResult,
} from "@/server/actions/admissions-communications";
import type { EmailDiagnosticsStatus } from "@/server/services/admissions/communications/email-diagnostics";

function newOperationKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "00000000-0000-4000-8000-000000000000";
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
  const selectedEntry = recipientEntries.find((e) => e.email === recipientEmail) ?? recipientEntries[0];

  const providerLabel = useMemo(() => {
    if (status.providerKind === "smtp") return "smtp";
    if (status.providerKind === "resend") return "resend";
    if (status.providerKind === "invalid") return "invalid";
    return String(status.providerKind);
  }, [status.providerKind]);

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

  const last = status.lastJob;
  const sendEnabled =
    canManage &&
    status.templateActive &&
    status.templateId &&
    status.outboundConfigured &&
    confirmSend;

  return (
    <div className="space-y-5">
      <AdmissionsSectionCard
        title="Provider readiness"
        description="Server-side configuration only. Secrets are never shown."
      >
        <dl className="grid gap-2 text-sm md:grid-cols-2">
          <div>
            <dt className="text-[var(--issm-muted)]">EMAIL_PROVIDER</dt>
            <dd className="font-medium">{providerLabel}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Outbound configured</dt>
            <dd className="font-medium">{status.outboundConfigured ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">SMTP credentials present</dt>
            <dd className="font-medium">{status.smtpConfigured ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Rate limit</dt>
            <dd className="font-medium">{status.rateLimitPerHour} diagnostic jobs / hour</dd>
          </div>
        </dl>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Approved diagnostic message"
        description="Template, subject and body are fixed. Arbitrary recipients are rejected server-side."
      >
        <dl className="space-y-2 text-sm">
          <div>
            <dt className="text-[var(--issm-muted)]">Template</dt>
            <dd className="font-medium">
              {status.templateCode}
              {status.templateActive ? " (active)" : " (missing or inactive)"}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Approved QA recipients</dt>
            <dd className="font-medium">
              <ul className="m-0 list-disc space-y-1 pl-4">
                {recipientEntries.map((entry) => (
                  <li key={entry.email}>
                    <span className="font-semibold">{entry.label}</span>
                    <span className="text-[var(--issm-muted)]"> — {entry.email}</span>
                    <span className="ml-1 text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                      ({entry.mailboxKind})
                    </span>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Resolved subject</dt>
            <dd className="font-medium whitespace-pre-wrap">{status.previewSubject ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">Resolved body</dt>
            <dd className="whitespace-pre-wrap rounded-md bg-[var(--issm-surface-muted)] p-3 text-[13px]">
              {status.previewBody ?? "—"}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-amber-800" role="note">
          SMTP job status SENT means the provider accepted the message. It does not prove inbox
          delivery. Check the mailbox and spam folder separately.
        </p>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Send diagnostic email"
        description="Creates one DIAGNOSTIC job with max_attempts=1. The scheduled worker sends at most once."
      >
        {!canManage ? (
          <p className="text-sm text-red-700">Only Admissions Admin / Manager can send diagnostics.</p>
        ) : (
          <form action={action} className="space-y-3">
            <input type="hidden" name="operationKey" value={operationKey} />
            <label className="block text-sm">
              Recipient (approved QA addresses only)
              <select
                name="recipientEmail"
                className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                required
              >
                {recipientEntries.map((entry) => (
                  <option key={entry.email} value={entry.email}>
                    {entry.label} — {entry.email}
                  </option>
                ))}
              </select>
            </label>
            {selectedEntry ? (
              <p className="m-0 text-[12px] text-[var(--issm-muted)]">
                Selected mailbox kind: <strong>{selectedEntry.mailboxKind}</strong>. Each send creates
                a separate job (max_attempts=1). SENT means provider accepted — not mailbox delivered.
              </p>
            ) : null}
            <label className="flex items-start gap-2 text-sm" htmlFor={confirmId}>
              <input
                id={confirmId}
                type="checkbox"
                className="mt-1"
                checked={confirmSend}
                onChange={(e) => setConfirmSend(e.target.checked)}
              />
              <span>
                I confirm this queues one diagnostic email to the selected approved QA address and
                does not contact applicants.
              </span>
            </label>
            <input type="hidden" name="confirmSend" value={confirmSend ? "true" : "false"} />
            <Button type="submit" disabled={!sendEnabled || pending}>
              {pending ? "Queuing…" : "Send test email"}
            </Button>
            {result?.ok ? (
              <p className="text-sm text-emerald-800" role="status">
                {result.message} Job ID: {result.jobId}
                {result.duplicate ? " (idempotent replay)" : ""}
              </p>
            ) : null}
            {result && !result.ok ? (
              <p className="text-sm text-red-700" role="alert">
                {result.message}
              </p>
            ) : null}
          </form>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Last diagnostic job" description="Most recent DIAGNOSTIC job for this institution.">
        {!last ? (
          <p className="text-sm text-[var(--issm-muted)]">No diagnostic jobs yet.</p>
        ) : (
          <dl className="grid gap-2 text-sm md:grid-cols-2">
            <div>
              <dt className="text-[var(--issm-muted)]">Status</dt>
              <dd>
                <AdmissionsStatusBadge label={last.status} tone="neutral" />
              </dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Attempts</dt>
              <dd className="font-medium">{last.attempt_count}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Recipient</dt>
              <dd className="font-medium">{last.recipient_address_redacted ?? last.recipient_key}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Created</dt>
              <dd className="font-medium">{new Date(last.created_at).toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Sent at</dt>
              <dd className="font-medium">
                {last.sent_at ? new Date(last.sent_at).toLocaleString() : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Error</dt>
              <dd className="font-medium">
                {last.last_error_category
                  ? `${last.last_error_category}${last.last_error_message ? `: ${last.last_error_message}` : ""}`
                  : "—"}
              </dd>
            </div>
          </dl>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
