"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useActionState } from "react";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  AutomationStatusGlossary,
  automationControlClassName,
} from "@/components/admissions/automation/automation-shell";
import {
  retryCommunicationJobAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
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
  return formatDisplayDateTime(date);
}

export function AutomationOperationsWorkspace({
  jobs,
  canManage,
  statusFilter,
  channelFilter,
  basePath = "/admissions/communications/email-automation",
  lockedChannel,
}: {
  jobs: AdmissionCommunicationJob[];
  canManage: boolean;
  statusFilter: string;
  channelFilter: string;
  basePath?: string;
  lockedChannel?: "EMAIL" | "WHATSAPP";
}) {
  const router = useRouter();

  return (
    <div className="space-y-5">
      <AutomationStatusGlossary />
      <AdmissionsSectionCard title="Filters" description="Narrow outbound job history for this institution.">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const params = new URLSearchParams();
            const status = String(data.get("status") ?? "ALL");
            const channel = String(data.get("channel") ?? "ALL");
            if (status !== "ALL") params.set("status", status);
            if (!lockedChannel && channel !== "ALL") params.set("channel", channel);
            if (basePath.includes("email-automation")) params.set("tab", "history");
            const qs = params.toString();
            router.push(`${basePath}${qs ? `?${qs}` : ""}`);
          }}
        >
          <select
            name="status"
            defaultValue={statusFilter}
            className={automationControlClassName}
            aria-label="Filter by status"
          >
            <option value="ALL">All statuses</option>
            {["PENDING", "PROCESSING", "SENT", "DELIVERED", "READ", "FAILED", "CANCELLED", "SKIPPED"].map(
              (s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ),
            )}
          </select>
          {lockedChannel ? (
            <input type="hidden" name="channel" value={lockedChannel} />
          ) : (
          <select
            name="channel"
            defaultValue={channelFilter}
            className={automationControlClassName}
            aria-label="Filter by channel"
          >
            <option value="ALL">All channels</option>
            <option value="EMAIL">Email</option>
            <option value="WHATSAPP">WhatsApp</option>
          </select>
          )}
          <Button type="submit" size="sm" variant="outline">
            Apply
          </Button>
        </form>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Jobs" description={`${jobs.length} recent job(s)`}>
        {jobs.length === 0 ? (
          <AdmissionsEmptyState title="No jobs" description="Outbound messages will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-[10px] uppercase text-[var(--issm-muted)]">
                  <th className="py-2 pr-3 font-semibold">Created</th>
                  <th className="py-2 pr-3 font-semibold">Channel</th>
                  <th className="py-2 pr-3 font-semibold">Trigger</th>
                  <th className="py-2 pr-3 font-semibold">Recipient</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Attempts</th>
                  <th className="py-2 pr-3 font-semibold">Error</th>
                  <th className="py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <JobRow key={job.id} job={job} canManage={canManage} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}

function JobRow({ job, canManage }: { job: AdmissionCommunicationJob; canManage: boolean }) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      retryCommunicationJobAction(formData),
    null,
  );
  useActionResultToast(result);

  const isDiagnostic = job.trigger_source === "DIAGNOSTIC";
  const canRetry =
    canManage &&
    !isDiagnostic &&
    (job.status === "FAILED" || job.status === "CANCELLED");

  return (
    <tr className="border-b border-[var(--issm-line)] align-top">
      <td className="py-2 pr-3 text-[12px]">{formatDateTime(job.created_at)}</td>
      <td className="py-2 pr-3 text-[12px]">{job.channel}</td>
      <td className="py-2 pr-3 text-[12px]">{job.trigger_source}</td>
      <td className="py-2 pr-3">
        <div className="text-[12px]">{job.recipient_type}</div>
        <div className="text-[11px] text-[var(--issm-muted)]">
          {job.recipient_address_redacted ?? "—"}
        </div>
      </td>
      <td className="py-2 pr-3">
        <AdmissionsStatusBadge label={job.status} tone={toneForStatus(job.status)} />
      </td>
      <td className="py-2 pr-3 tabular-nums text-[12px]">
        {job.attempt_count}
        {typeof job.max_attempts === "number" ? `/${job.max_attempts}` : ""}
      </td>
      <td className="py-2 pr-3 text-[12px] text-[var(--issm-muted)]">
        {job.last_error_category ?? "—"}
        {job.last_error_message ? (
          <div className="max-w-[220px] truncate" title={job.last_error_message}>
            {job.last_error_message}
          </div>
        ) : null}
      </td>
      <td className="py-2">
        {canRetry ? (
          <form data-issm-confirm="save" action={action}>
            <input type="hidden" name="jobId" value={job.id} />
            <Button type="submit" size="sm" variant="outline" disabled={pending} loading={pending} loadingLabel="…">
              Retry
            </Button>
            {result && !result.ok ? (
              <p className="mt-1 text-xs text-[var(--issm-danger)]">{result.message}</p>
            ) : null}
          </form>
        ) : isDiagnostic ? (
          <span className="text-[11px] text-[var(--issm-muted)]">No retry</span>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}
