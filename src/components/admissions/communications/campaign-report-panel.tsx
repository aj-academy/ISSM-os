"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AdmissionsEmptyState, AdmissionsErrorState } from "@/components/admissions/ui";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { staffDeliveryErrorText } from "@/lib/admissions/staff-delivery-error";
import type { CampaignReportChannel } from "@/lib/admissions/communications/campaign-report-policy";

function humanizeStatus(value: string) {
  return value
    .replace(/[._-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

type ReportPayload = {
  name: string;
  status: string;
  selected: number;
  eligible: number;
  excluded: number;
  queued: number;
  jobs: {
    pending: number;
    processing: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    cancelled: number;
    skipped: number;
    bounced: number | null;
    replied: number | null;
  };
  recipients: Array<{
    jobId: string;
    address: string | null;
    status: string;
    sentAt: string | null;
    deliveredAt: string | null;
    readAt: string | null;
    lastErrorMessage: string | null;
  }>;
  page: number;
  recipientTotal: number;
};

export function CampaignReportPanel({
  channel,
  campaignId,
  endpoint,
}: {
  channel: CampaignReportChannel;
  campaignId: string;
  endpoint: string;
}) {
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(page = 1) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "report", campaignId, page }),
      });
      const payload = (await response.json()) as Record<string, unknown>;
      if (!response.ok || payload.ok !== true || !payload.report) {
        throw new Error(typeof payload.message === "string" ? payload.message : "Unable to load the campaign report.");
      }
      setReport(payload.report as ReportPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the campaign report.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-2">
      <Button type="button" size="row" variant="outline" loading={busy} onClick={() => void load(report?.page ?? 1)}>
        {report ? "Refresh report" : "View report"}
      </Button>
      {error ? <AdmissionsErrorState title="Campaign report" description={error} /> : null}
      {report ? (
        <div className="rounded-md border border-[var(--issm-line)] p-2">
          <p className="m-0 text-[12px] text-[var(--issm-ink)]">
            Selected {report.selected} · eligible {report.eligible} · excluded {report.excluded} · queued {report.queued}
          </p>
          {report.status === "COMPLETED" ? (
            <p className="m-0 text-[12px] font-semibold text-[var(--issm-ink)]">
              Successful {report.jobs.sent + report.jobs.delivered + report.jobs.read} · failed {report.jobs.failed}
            </p>
          ) : null}
          <p className="m-0 text-[12px] text-[var(--issm-muted)]">
            Pending {report.jobs.pending} · processing {report.jobs.processing} · sent {report.jobs.sent} · delivered{" "}
            {report.jobs.delivered} · read {report.jobs.read} · failed {report.jobs.failed} · cancelled {report.jobs.cancelled}
            {report.jobs.bounced === null ? "" : ` · bounced ${report.jobs.bounced}`}
            {report.jobs.replied === null ? " · replies are shown on the lead and inbox history" : ` · replied ${report.jobs.replied}`}
          </p>
          {report.recipients.length === 0 ? (
            <AdmissionsEmptyState title="No recipients yet" description="Recipient rows appear after this campaign is queued." />
          ) : (
            <ul className="mt-2 m-0 list-none space-y-1 p-0">
              {report.recipients.map((row) => {
                const failure = staffDeliveryErrorText(null, row.lastErrorMessage);
                return (
                <li key={row.jobId} className="text-[12px] text-[var(--issm-ink)]">
                  {row.address ?? "Redacted"} · {humanizeStatus(row.status)}
                  {row.sentAt ? ` · sent ${formatDisplayDateTime(row.sentAt)}` : ""}
                  {row.deliveredAt ? ` · delivered ${formatDisplayDateTime(row.deliveredAt)}` : ""}
                  {channel === "WHATSAPP" && row.readAt ? ` · read ${formatDisplayDateTime(row.readAt)}` : ""}
                  {failure ? ` · ${failure}` : ""}
                </li>
                );
              })}
            </ul>
          )}
          {report.recipientTotal > report.recipients.length || report.page > 1 ? (
            <div className="mt-2 flex gap-2">
              <Button type="button" size="row" variant="outline" disabled={report.page <= 1 || busy} onClick={() => void load(report.page - 1)}>
                Previous
              </Button>
              <Button
                type="button"
                size="row"
                variant="outline"
                disabled={report.page * 50 >= report.recipientTotal || busy}
                onClick={() => void load(report.page + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
