"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { Button } from "@/components/ui/button";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  retryCommunicationJobAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import { staffCommunicationDeliveryLabel } from "@/lib/admissions/staff-email-status";
import type { AdmissionCommunicationJob } from "@/types/admissions";

function toneForStatus(status: string) {
  switch (status) {
    case "SENT":
    case "DELIVERED":
    case "READ":
      return "success" as const;
    case "FAILED":
      return "danger" as const;
    case "PENDING":
    case "PROCESSING":
      return "info" as const;
    default:
      return "neutral" as const;
  }
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function sanitizeFailureDetail(job: AdmissionCommunicationJob) {
  const category = job.last_error_category?.trim();
  const message = job.last_error_message?.trim();
  if (!category && !message) return null;
  // Never surface provider credentials or stack-like dumps in the application tab.
  const safeMessage =
    message && !/api[_-]?key|bearer|stack|password|authorization/i.test(message)
      ? message.slice(0, 180)
      : null;
  if (category && safeMessage) return `${category}: ${safeMessage}`;
  return category || safeMessage;
}

function CommunicationJobRow({
  job,
  canRetry,
}: {
  job: AdmissionCommunicationJob;
  canRetry: boolean;
}) {
  const router = useRouter();
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) => {
      const next = await retryCommunicationJobAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );
  useActionResultToast(result);
  const failure = sanitizeFailureDetail(job);
  const delivery = staffCommunicationDeliveryLabel({
    channel: job.channel,
    status: job.status,
    providerMessageId: job.provider_message_id,
  });
  const showRetry = canRetry && (job.status === "FAILED" || job.status === "CANCELLED");
  const showDeliveryTimestamps =
    delivery === "Sent" || delivery === "Delivered" || delivery === "Read";

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
      <div className="min-w-0 flex-1">
        <p className="m-0 font-medium">
          {job.channel} · {job.origin ?? job.trigger_source}
          {job.custom_subject ? ` · ${job.custom_subject.slice(0, 80)}` : null}
        </p>
        <p className="m-0 text-[var(--issm-muted)]">
          {formatDateTime(job.created_at)} · {job.recipient_address_redacted ?? job.recipient_type}
          {job.cc_addresses_redacted?.length
            ? ` · CC ${job.cc_addresses_redacted.length}`
            : null}
          {job.bcc_addresses_redacted?.length
            ? ` · BCC ${job.bcc_addresses_redacted.length}`
            : null}
          {job.message_class ? ` · ${job.message_class}` : null}
          {job.attempt_count > 0 ? ` · Attempt ${job.attempt_count}` : null}
        </p>
        {showDeliveryTimestamps ? (
          <p className="m-0 text-[11px] text-[var(--issm-muted)]">
            {job.sent_at ? `Sent ${formatDateTime(job.sent_at)}` : job.provider_message_id ? "Provider accepted" : null}
            {job.delivered_at ? ` · Delivered ${formatDateTime(job.delivered_at)}` : ""}
            {job.read_at ? ` · Read ${formatDateTime(job.read_at)}` : ""}
          </p>
        ) : null}
        {failure ? (
          <p className="m-0 mt-1 text-[12px] text-red-700" role="status">
            {failure}
          </p>
        ) : null}
        {result && !result.ok ? (
          <p className="m-0 mt-1 text-[12px] text-red-700">{result.message}</p>
        ) : null}
        {result?.ok ? (
          <p className="m-0 mt-1 text-[12px] text-emerald-800">{result.message}</p>
        ) : null}
      </div>
      <div className="flex flex-col items-end gap-1">
        <AdmissionsStatusBadge label={delivery} tone={toneForStatus(job.status)} />
        {showRetry ? (
          <form data-issm-confirm="save" action={action}>
            <input type="hidden" name="jobId" value={job.id} />
            <Button type="submit" size="sm" variant="outline" disabled={pending}>
              {pending ? "Retrying…" : "Retry"}
            </Button>
          </form>
        ) : null}
      </div>
    </li>
  );
}

/** Compact communications history for lead / application detail pages. */
export function CommunicationsHistorySection({
  jobs,
  title = "Communications",
  canRetry = false,
}: {
  jobs: AdmissionCommunicationJob[];
  title?: string;
  canRetry?: boolean;
}) {
  return (
    <AdmissionsSectionCard title={title} description="Outbound automation and manual messages.">
      {jobs.length === 0 ? (
        <AdmissionsEmptyState title="No messages yet" description="Automated or manual sends will list here." />
      ) : (
        <ul className="divide-y divide-[var(--issm-border)]">
          {jobs.map((job) => (
            <CommunicationJobRow key={job.id} job={job} canRetry={canRetry} />
          ))}
        </ul>
      )}
    </AdmissionsSectionCard>
  );
}
