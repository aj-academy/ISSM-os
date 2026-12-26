import Link from "next/link";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { emailCenterFiltersToParams, type EmailCenterFilters } from "@/lib/admissions/email-center/filters";
import { staffDeliveryErrorText } from "@/lib/admissions/staff-delivery-error";
import type { EmailCenterHistoryResult } from "@/server/services/admissions/communications/email-center";

function humanizeStatus(value: string) {
  return value
    .replace(/[._-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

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

function hrefFor(
  filters: EmailCenterFilters,
  patch: Partial<EmailCenterFilters>,
  basePath: string,
) {
  const params = emailCenterFiltersToParams({ ...filters, ...patch });
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function EmailCenterHistoryPanel({
  filters,
  history,
  basePath = "/admissions/communications/email-campaigns",
}: {
  filters: EmailCenterFilters;
  history: EmailCenterHistoryResult;
  basePath?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(history.total / history.pageSize));
  const detail = history.detail;

  return (
    <div className="space-y-5">
      <AdmissionsSectionCard
        title="Email history"
        description={`${history.total} ${history.total === 1 ? "email" : "emails"} · ${history.dateRangeLabel} · ${history.timeZone}`}
      >
        {history.rows.length === 0 ? (
          <AdmissionsEmptyState
            title="No emails match these filters"
            description="Try widening the date range or clearing recipient/subject search."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-[10px] uppercase text-[var(--issm-muted)]">
                  <th className="py-2 pr-3 font-semibold">Date / time</th>
                  <th className="py-2 pr-3 font-semibold">Recipient</th>
                  <th className="py-2 pr-3 font-semibold">Subject</th>
                  <th className="py-2 pr-3 font-semibold">Type</th>
                  <th className="py-2 pr-3 font-semibold">Origin</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Attempts</th>
                  <th className="py-2 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody>
                {history.rows.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--issm-line)]/70 align-top">
                    <td className="py-2 pr-3 whitespace-nowrap text-[var(--issm-ink)]">{row.createdAtLabel}</td>
                    <td className="py-2 pr-3 text-[var(--issm-ink)]">{row.recipient}</td>
                    <td className="py-2 pr-3 max-w-[14rem] truncate text-[var(--issm-ink)]" title={row.subject}>
                      {row.subject}
                    </td>
                    <td className="py-2 pr-3 text-[var(--issm-muted)]">{row.emailTypeLabel}</td>
                    <td className="py-2 pr-3 text-[var(--issm-muted)]">{row.originLabel}</td>
                    <td className="py-2 pr-3">
                      <AdmissionsStatusBadge tone={toneForStatus(row.status)} label={humanizeStatus(row.status)} />
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{row.attemptCount}</td>
                    <td className="py-2">
                      <Link
                        href={hrefFor(filters, { tab: "history", jobId: row.id }, basePath)}
                        prefetch={false}
                        className="text-sm font-medium text-[var(--issm-brand)] no-underline hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {history.total > history.pageSize ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--issm-muted)]">
            <span>
              Page {history.page} of {totalPages}
            </span>
            <div className="flex gap-2">
              {history.page > 1 ? (
                <Link
                  href={hrefFor(filters, { page: history.page - 1, jobId: null }, basePath)}
                  prefetch={false}
                  className="font-medium text-[var(--issm-brand)] no-underline hover:underline"
                >
                  Previous
                </Link>
              ) : null}
              {history.page < totalPages ? (
                <Link
                  href={hrefFor(filters, { page: history.page + 1, jobId: null }, basePath)}
                  prefetch={false}
                  className="font-medium text-[var(--issm-brand)] no-underline hover:underline"
                >
                  Next
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </AdmissionsSectionCard>

      {detail ? (
        <AdmissionsSectionCard
          title="Email detail"
          description={detail.deliveryNote}
          actions={
            <Link
              href={hrefFor(filters, { jobId: null }, basePath)}
              prefetch={false}
              className="text-sm text-[var(--issm-muted)] no-underline hover:text-[var(--issm-ink)]"
            >
              Close
            </Link>
          }
        >
          <dl className="m-0 grid gap-3 sm:grid-cols-2">
            {[
              ["Recipient", detail.recipient],
              ["Subject", detail.subject],
              ["Template", detail.templateName ?? detail.templateCode ?? "—"],
              ["Trigger", humanizeStatus(detail.triggerSource)],
              ["Created", detail.createdAtLabel],
              ["Sent", detail.sentAtLabel],
              ["Status", humanizeStatus(detail.status)],
              ["Attempts", String(detail.attemptCount)],
              ["Failure reason", staffDeliveryErrorText(detail.lastErrorCategory, detail.lastErrorMessage) ?? "—"],
              ["Provider message id", detail.providerMessageId ?? "—"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">{label}</dt>
                <dd className="m-0 mt-0.5 break-words text-sm text-[var(--issm-ink)]">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-3 text-sm">
            {detail.leadId ? (
              <Link href={`/admissions/leads/${detail.leadId}`} prefetch={false} className="text-[var(--issm-brand)] no-underline hover:underline">
                Open related lead
              </Link>
            ) : null}
            {detail.applicationId ? (
              <Link
                href={`/admissions/applications/${detail.applicationId}`}
                prefetch={false}
                className="text-[var(--issm-brand)] no-underline hover:underline"
              >
                Open related application
              </Link>
            ) : null}
          </div>
          {detail.attempts.length > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">Attempt history</p>
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] text-[10px] uppercase text-[var(--issm-muted)]">
                    <th className="py-1 pr-2">#</th>
                    <th className="py-1 pr-2">When</th>
                    <th className="py-1 pr-2">Result</th>
                    <th className="py-1 pr-2">Provider id</th>
                    <th className="py-1">Error</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.attempts.map((a) => (
                    <tr key={`${a.attemptNumber}-${a.attemptedAt}`} className="border-b border-[var(--issm-line)]/60">
                      <td className="py-1.5 pr-2 tabular-nums">{a.attemptNumber}</td>
                      <td className="py-1.5 pr-2 whitespace-nowrap">{a.attemptedAtLabel}</td>
                      <td className="py-1.5 pr-2">{a.result}</td>
                      <td className="py-1.5 pr-2 break-all">{a.providerMessageId ?? "—"}</td>
                      <td className="py-1.5 break-words">{a.errorMessage ?? a.errorCategory ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}
