"use client";

import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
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

/** Compact communications history for lead / application detail pages. */
export function CommunicationsHistorySection({
  jobs,
  title = "Communications",
}: {
  jobs: AdmissionCommunicationJob[];
  title?: string;
}) {
  return (
    <AdmissionsSectionCard title={title} description="Outbound automation and manual messages.">
      {jobs.length === 0 ? (
        <AdmissionsEmptyState title="No messages yet" description="Automated or manual sends will list here." />
      ) : (
        <ul className="divide-y divide-[var(--issm-border)]">
          {jobs.map((job) => (
            <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div>
                <p className="m-0 font-medium">
                  {job.channel} · {job.trigger_source}
                </p>
                <p className="m-0 text-[var(--issm-muted)]">
                  {formatDateTime(job.created_at)} · {job.recipient_address_redacted ?? job.recipient_type}
                </p>
              </div>
              <AdmissionsStatusBadge label={job.status} tone={toneForStatus(job.status)} />
            </li>
          ))}
        </ul>
      )}
    </AdmissionsSectionCard>
  );
}
