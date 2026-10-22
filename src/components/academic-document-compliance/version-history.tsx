"use client";

import {
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS,
  type AcademicDocumentReviewEvent,
  type AcademicDocumentSubmission,
} from "@/types/academic-document-compliance";

function formatWhen(value: string | null | undefined) {
  if (!value) return "—";
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return `${date.toLocaleString("en-GB", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    })} UTC`;
  } catch {
    return value;
  }
}

export function versionHistoryPhase(input: {
  pending: boolean;
  versionCount: number;
  eventCount: number;
}): "loading" | "empty" | "ready" {
  if (input.versionCount > 0 || input.eventCount > 0) return "ready";
  if (input.pending) return "loading";
  return "empty";
}

export function VersionHistory({
  versions,
  events,
  onDownload,
  pending = false,
}: {
  versions: AcademicDocumentSubmission[];
  events: AcademicDocumentReviewEvent[];
  onDownload?: (submissionId: string) => void;
  pending?: boolean;
}) {
  const phase = versionHistoryPhase({
    pending,
    versionCount: versions.length,
    eventCount: events.length,
  });
  if (phase === "loading") {
    return (
      <p className="py-4 text-[13px] text-[var(--issm-muted)]" role="status">
        Loading version history…
      </p>
    );
  }
  if (phase === "empty") {
    return (
      <p className="py-4 text-[13px] text-[var(--issm-muted)]" data-empty-state="versions">
        No version history yet.
      </p>
    );
  }

  return (
    <div className="space-y-4 text-[13px]">
      <section aria-label="Submission versions">
        <h3 className="mb-2 text-[14px] font-semibold text-[var(--issm-ink)]">Versions</h3>
        <ul className="space-y-2">
          {versions.map((version) => (
            <li
              key={version.id}
              className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-[var(--issm-ink)]">
                    Version {version.version}
                    {version.isCurrent ? " · Current" : ""}
                  </p>
                  <p className="text-[var(--issm-muted)]">
                    Status: {ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[version.status]}
                  </p>
                  <p className="text-[var(--issm-muted)]">
                    {version.originalFileName} · uploaded {formatWhen(version.uploadedAt)}
                  </p>
                  {version.reviewReason ? (
                    <p className="mt-1 text-[var(--issm-muted)]">Reason: {version.reviewReason}</p>
                  ) : null}
                </div>
                {onDownload ? (
                  <button
                    type="button"
                    className="text-[12px] font-medium underline-offset-2 hover:underline"
                    disabled={pending}
                    onClick={() => onDownload(version.id)}
                  >
                    Download
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {events.length > 0 ? (
        <section aria-label="Review events">
          <h3 className="mb-2 text-[14px] font-semibold text-[var(--issm-ink)]">Review events</h3>
          <ol className="space-y-2">
            {events.map((event) => (
              <li
                key={event.id}
                className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2"
              >
                <p className="font-medium text-[var(--issm-ink)]">
                  {event.fromStatus
                    ? `${ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[event.fromStatus]} → `
                    : ""}
                  {ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[event.toStatus]}
                </p>
                <p className="text-[var(--issm-muted)]">
                  {formatWhen(event.createdAt)}
                  {event.actorRole ? ` · ${event.actorRole}` : ""}
                </p>
                {event.reason ? (
                  <p className="mt-1 text-[var(--issm-muted)]">Reason: {event.reason}</p>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
