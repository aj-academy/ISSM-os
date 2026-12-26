"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { Button } from "@/components/ui/button";
import {
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  type AdmissionsStatusTone,
} from "@/components/admissions/ui";
import {
  queueWhatsAppDiagnosticAction,
  type QueueWhatsAppDiagnosticActionResult,
} from "@/server/actions/admissions-communications";
import { staffCommunicationDeliveryLabel } from "@/lib/admissions/staff-email-status";
import { staffDeliveryErrorText } from "@/lib/admissions/staff-delivery-error";
import type { WhatsAppDiagnosticsStatus } from "@/server/services/admissions/communications/whatsapp-diagnostics";
import type { AdmissionCommunicationJob } from "@/types/admissions";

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

function formatWhen(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

function JobRow({ job }: { job: AdmissionCommunicationJob }) {
  const label = staffCommunicationDeliveryLabel({
    channel: job.channel,
    status: job.status,
    providerMessageId: job.provider_message_id,
  });
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--issm-border)] py-2 text-sm last:border-0">
      <div>
        <p className="m-0 font-medium">{label}</p>
        <p className="m-0 text-[11px] text-[var(--issm-muted)]">
          {formatWhen(job.created_at)}
          {job.sent_at ? ` · Sent ${formatWhen(job.sent_at)}` : ""}
          {job.delivered_at ? ` · Delivered ${formatWhen(job.delivered_at)}` : ""}
          {job.read_at ? ` · Read ${formatWhen(job.read_at)}` : ""}
        </p>
        <p className="m-0 text-[11px] text-[var(--issm-muted)]">
          {job.recipient_address_redacted ?? "redacted"} · {job.id}
        </p>
        {job.last_error_category || job.last_error_message ? (
          <p className="m-0 mt-1 text-[12px] text-red-700">
            {staffDeliveryErrorText(job.last_error_category, job.last_error_message)}
          </p>
        ) : null}
      </div>
      <AdmissionsStatusBadge label={job.status} tone={toneForJobStatus(job.status)} />
    </li>
  );
}

export function WhatsAppDiagnosticsWorkspace({
  status,
  canManage,
}: {
  status: WhatsAppDiagnosticsStatus;
  canManage: boolean;
}) {
  const router = useRouter();
  const [operationKey, setOperationKey] = useState(newOperationKey);
  const [recipient, setRecipient] = useState(status.approvedRecipientEntries[0]?.e164 ?? "");
  const [confirmSend, setConfirmSend] = useState(false);
  const [confirmTestConsent, setConfirmTestConsent] = useState(false);

  const selected = useMemo(
    () => status.approvedRecipientEntries.find((e) => e.e164 === recipient) ?? null,
    [status.approvedRecipientEntries, recipient],
  );

  const [result, action, pending] = useActionState(
    async (_prev: QueueWhatsAppDiagnosticActionResult | null, formData: FormData) => {
      const next = await queueWhatsAppDiagnosticAction(formData);
      if (next.ok) {
        setOperationKey(newOperationKey());
        setConfirmSend(false);
        setConfirmTestConsent(false);
        router.refresh();
      }
      return next;
    },
    null,
  );
  useActionResultToast(result, {
    partial: Boolean(result?.ok && result.duplicate),
  });

  if (!canManage) {
    return <p className="text-sm text-[var(--issm-danger)]">Administrator access required.</p>;
  }

  const blockedReasons: string[] = [];
  if (!status.channelEnabled) blockedReasons.push("WhatsApp channel is disabled");
  if (!status.liveEnabled) blockedReasons.push("Live sending is off");
  if (!status.secretsConfigured) blockedReasons.push("WhatsApp connection details are incomplete");
  if (!status.templateActive) blockedReasons.push(`The diagnostic template is missing or inactive`);
  if (status.approvedRecipientEntries.length === 0) {
    blockedReasons.push("No approved staff test numbers are configured");
  }

  return (
    <div className="grid gap-4">
      <AdmissionsSectionCard
        title="WhatsApp diagnostics"
        description="Diagnostic messages go only to approved staff numbers. Live sending must be on."
      >
        <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Channel</p>
            <p className="m-0 mt-1">{status.channelEnabled ? "Enabled" : "Disabled"}</p>
          </div>
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Live sending</p>
            <p className="m-0 mt-1">{status.liveEnabled ? "ON" : "OFF"}</p>
          </div>
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Secrets</p>
            <p className="m-0 mt-1">{status.secretsConfigured ? "Configured" : "Missing"}</p>
          </div>
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Rate limit</p>
            <p className="m-0 mt-1">{status.rateLimitPerHour} / hour</p>
          </div>
        </div>
        {blockedReasons.length > 0 ? (
          <ul className="mt-3 list-disc pl-5 text-sm text-amber-800">
            {blockedReasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ) : null}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Queue diagnostic" description="Send only to approved staff test numbers. Test consent is required.">
        <form data-issm-confirm="save" action={action} className="grid max-w-xl gap-3">
          <input type="hidden" name="operationKey" value={operationKey} />
          <input type="hidden" name="confirmSend" value={confirmSend ? "true" : "false"} />
          <input
            type="hidden"
            name="confirmTestConsent"
            value={confirmTestConsent ? "true" : "false"}
          />
          <label className="grid gap-1 text-sm">
            <span className="text-[11px] font-semibold uppercase text-[var(--issm-muted)]">
              Staff handset
            </span>
            <select
              name="recipientMobile"
              className="h-9 rounded-md border border-[var(--issm-border)] bg-white px-2"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              required
            >
              {status.approvedRecipientEntries.length === 0 ? (
                <option value="">No approved staff test numbers</option>
              ) : (
                status.approvedRecipientEntries.map((e) => (
                  <option key={e.e164} value={e.e164}>
                    {e.label} ({e.display})
                  </option>
                ))
              )}
            </select>
          </label>
          <div className="rounded-md border border-[var(--issm-border)] bg-[var(--issm-surface-muted)] p-3 text-sm">
            <p className="m-0 text-[11px] font-semibold uppercase text-[var(--issm-muted)]">Preview</p>
            <p className="m-0 mt-1 whitespace-pre-wrap">
              {status.previewBody || status.whatsappTemplateName || "No template preview"}
            </p>
            <p className="m-0 mt-2 text-[11px] text-[var(--issm-muted)]">
              Template {status.templateCode}
              {selected ? ` → ${selected.display}` : ""}
            </p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={confirmTestConsent}
              onChange={(e) => setConfirmTestConsent(e.target.checked)}
            />
            <span>I confirm the handset owner consented to this diagnostic test message.</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={confirmSend}
              onChange={(e) => setConfirmSend(e.target.checked)}
            />
            <span>Queue this diagnostic WhatsApp send. Live sending is checked again before it is sent.</span>
          </label>
          <Button
            type="submit"
            disabled={
              pending ||
              blockedReasons.length > 0 ||
              !confirmSend ||
              !confirmTestConsent ||
              !recipient
            }
           loading={pending} loadingLabel="Queueing…">
            Queue WhatsApp diagnostic
          </Button>
          {result && !result.ok ? (
            <p className="m-0 text-xs text-red-700">{result.message}</p>
          ) : null}
          {result?.ok ? (
            <p className="m-0 text-xs text-emerald-800">
              {result.message} · Job {result.jobId}
            </p>
          ) : null}
        </form>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Recent diagnostic jobs" description="Queued / sent / delivered / read / failed.">
        {status.recentJobs.length === 0 ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">No WhatsApp diagnostics yet.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {status.recentJobs.map((job) => (
              <JobRow key={job.id} job={job} />
            ))}
          </ul>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
