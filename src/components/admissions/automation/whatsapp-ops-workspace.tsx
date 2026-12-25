"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { automationControlClassName } from "@/components/admissions/automation/automation-shell";
import {
  acknowledgeWhatsAppOpsAlertAction,
  cancelPendingWhatsAppJobAction,
  disableWhatsAppLiveKillSwitchAction,
  replayWhatsAppWebhookEventAction,
  retryCommunicationJobAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import type {
  WhatsAppOpsAlertView,
  WhatsAppOpsDashboardView,
  WhatsAppOpsJobView,
  WhatsAppOpsWebhookView,
} from "@/lib/admissions/communications/whatsapp-ops-policy";

function toneForStatus(status: string) {
  if (status === "SENT" || status === "DELIVERED" || status === "READ") return "success" as const;
  if (status === "FAILED") return "danger" as const;
  if (status === "PENDING" || status === "PROCESSING") return "info" as const;
  return "neutral" as const;
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

export function WhatsAppOpsWorkspace({
  dashboard,
  canManage,
  statusFilter,
  q,
  from,
  to,
  basePath = "/admissions/communications/whatsapp-automation?tab=ops",
}: {
  dashboard: WhatsAppOpsDashboardView | null;
  canManage: boolean;
  statusFilter: string;
  q: string;
  from: string;
  to: string;
  basePath?: string;
}) {
  const router = useRouter();
  const m = dashboard?.metrics;

  if (!canManage) {
    return (
      <AdmissionsEmptyState
        title="WhatsApp operations restricted"
        description="Only Admissions Admin or Manager can view WhatsApp monitoring."
      />
    );
  }

  if (!dashboard || !m) {
    return (
      <AdmissionsEmptyState
        title="Operations snapshot unavailable"
        description="Metrics could not be loaded for this institution."
      />
    );
  }

  return (
    <div className="space-y-5">
      <AdmissionsSectionCard
        title="Live kill switch"
        description="Uses the existing channel live_enabled flag. Enabling live from this screen is blocked."
      >
        <div className="flex flex-wrap items-center gap-3">
          <AdmissionsStatusBadge
            label={m.liveEnabled ? "LIVE ON" : "LIVE OFF"}
            tone={m.liveEnabled ? "danger" : "success"}
          />
          <AdmissionsStatusBadge
            label={m.channelEnabled ? "Channel enabled" : "Channel disabled"}
            tone={m.channelEnabled ? "info" : "warning"}
          />
          <KillSwitchForm liveEnabled={m.liveEnabled} />
        </div>
        {dashboard.configIssues.length > 0 ? (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-[12px] text-[var(--issm-muted)]">
            {dashboard.configIssues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        ) : null}
      </AdmissionsSectionCard>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <AdmissionsStatCard label="Pending / queued" value={m.pending} tone="warning" />
        <AdmissionsStatCard label="Processing" value={m.processing} tone="default" />
        <AdmissionsStatCard
          label="Provider accepted (SENT)"
          value={m.providerAccepted}
          tone="success"
          hint="API accepted — not delivery proof"
        />
        <AdmissionsStatCard label="Delivered" value={m.delivered} tone="success" />
        <AdmissionsStatCard label="Read" value={m.read} tone="success" />
        <AdmissionsStatCard label="Failed" value={m.failed} tone="danger" />
        <AdmissionsStatCard label="Retry-eligible" value={m.retryEligible} tone="warning" />
        <AdmissionsStatCard label="Stuck" value={m.stuck} tone="danger" />
        <AdmissionsStatCard label="Cancelled" value={m.cancelled} tone="default" />
        <AdmissionsStatCard label="Webhook failed" value={m.webhookFailed} tone="danger" />
        <AdmissionsStatCard label="Webhook backlog" value={m.webhookBacklog} tone="warning" />
        <AdmissionsStatCard
          label="Journeys disabled"
          value={m.disabledJourneys}
          tone="default"
          hint={`${m.enabledJourneys} enabled`}
        />
      </div>

      <AdmissionsSectionCard
        title="Operational alerts"
        description="In-app Lead Ops alerts. No Meta or student message content. Email alerts are not sent from this screen."
      >
        {dashboard.alerts.length === 0 ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">No open alerts.</p>
        ) : (
          <ul className="space-y-3">
            {dashboard.alerts.map((alert) => (
              <AlertRow key={alert.alertKey} alert={alert} />
            ))}
          </ul>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Filters" description="Institution-scoped WhatsApp jobs only.">
        <form data-issm-confirm="save"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const params = new URLSearchParams();
            const status = String(data.get("status") ?? "ALL");
            const query = String(data.get("q") ?? "").trim();
            const fromVal = String(data.get("from") ?? "").trim();
            const toVal = String(data.get("to") ?? "").trim();
            if (status !== "ALL") params.set("status", status);
            if (query) params.set("q", query);
            if (fromVal) params.set("from", fromVal);
            if (toVal) params.set("to", toVal);
            const qs = params.toString();
            const join = basePath.includes("?") ? "&" : "?";
            router.push(qs ? `${basePath}${join}${qs}` : basePath);
          }}
        >
          <label className="text-sm">
            Status
            <select
              name="status"
              defaultValue={statusFilter}
              className={`mt-1 ${automationControlClassName}`}
            >
              <option value="ALL">All</option>
              {[
                "PENDING",
                "PROCESSING",
                "SENT",
                "DELIVERED",
                "READ",
                "FAILED",
                "CANCELLED",
                "STUCK",
                "RETRY_ELIGIBLE",
              ].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Search
            <Input name="q" defaultValue={q} className="mt-1" placeholder="id / error / recipient" />
          </label>
          <label className="text-sm">
            From (ISO)
            <Input name="from" defaultValue={from} className="mt-1" placeholder="2026-11-01" />
          </label>
          <label className="text-sm">
            To (ISO)
            <Input name="to" defaultValue={to} className="mt-1" placeholder="2026-11-30" />
          </label>
          <div className="flex items-end">
            <Button type="submit" size="sm" variant="outline">
              Apply
            </Button>
          </div>
        </form>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="WhatsApp jobs"
        description={`${dashboard.jobs.length} row(s). SENT = provider accepted, not delivered.`}
      >
        {dashboard.jobs.length === 0 ? (
          <AdmissionsEmptyState title="No WhatsApp jobs" description="Queued and historical jobs appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-[10px] uppercase text-[var(--issm-muted)]">
                  <th className="py-2 pr-3 font-semibold">Created</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Bucket</th>
                  <th className="py-2 pr-3 font-semibold">Attempts</th>
                  <th className="py-2 pr-3 font-semibold">Error</th>
                  <th className="py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.jobs.map((job) => (
                  <JobRow key={job.id} job={job} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Webhook ledger"
        description={`Last event: ${formatDateTime(m.lastWebhookAt)}. Replay only uses previously verified sanitized envelopes — signature is not bypassed for new payloads.`}
      >
        {dashboard.webhooks.length === 0 ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]">No webhook events recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-[10px] uppercase text-[var(--issm-muted)]">
                  <th className="py-2 pr-3 font-semibold">Received</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Counts</th>
                  <th className="py-2 pr-3 font-semibold">Error</th>
                  <th className="py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.webhooks.map((row) => (
                  <WebhookRow key={row.id} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}

function KillSwitchForm({ liveEnabled }: { liveEnabled: boolean }) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null) =>
      disableWhatsAppLiveKillSwitchAction(),
    null,
  );
  useActionResultToast(result);
  return (
    <form data-issm-confirm="save" action={action} className="flex flex-wrap items-center gap-2">
      <Button type="submit" size="sm" variant="outline" disabled={pending || !liveEnabled}>
        {pending ? "Updating…" : liveEnabled ? "Force kill switch OFF" : "Confirm kill switch OFF"}
      </Button>
      {result ? (
        <span
          className={`text-[12px] ${result.ok ? "text-[var(--issm-success)]" : "text-[var(--issm-danger)]"}`}
        >
          {result.message}
        </span>
      ) : null}
    </form>
  );
}

function AlertRow({ alert }: { alert: WhatsAppOpsAlertView }) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      acknowledgeWhatsAppOpsAlertAction(formData),
    null,
  );
  useActionResultToast(result);
  return (
    <li className="rounded-md border border-[var(--issm-line)] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <AdmissionsStatusBadge
              label={alert.severity}
              tone={alert.severity === "CRITICAL" ? "danger" : alert.severity === "WARNING" ? "warning" : "info"}
            />
            <span className="text-sm font-semibold">{alert.title}</span>
          </div>
          <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">{alert.summary}</p>
          {alert.acknowledgedAt ? (
            <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
              Acknowledged {formatDateTime(alert.acknowledgedAt)}
            </p>
          ) : null}
        </div>
        {!alert.acknowledgedAt ? (
          <form data-issm-confirm="save" action={action}>
            <input type="hidden" name="alertKey" value={alert.alertKey} />
            <Button type="submit" size="sm" variant="outline" disabled={pending} loading={pending} loadingLabel="…">
              Acknowledge
            </Button>
          </form>
        ) : null}
      </div>
      {result && !result.ok ? (
        <p className="mt-1 text-[12px] text-[var(--issm-danger)]">{result.message}</p>
      ) : null}
    </li>
  );
}

function JobRow({ job }: { job: WhatsAppOpsJobView }) {
  const [retryResult, retryAction, retryPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      retryCommunicationJobAction(formData),
    null,
  );
  const [cancelResult, cancelAction, cancelPending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      cancelPendingWhatsAppJobAction(formData),
    null,
  );
  useActionResultToast(retryResult);
  useActionResultToast(cancelResult);

  return (
    <tr className="border-b border-[var(--issm-line)] align-top">
      <td className="py-2 pr-3 text-[12px]">{formatDateTime(job.created_at)}</td>
      <td className="py-2 pr-3">
        <AdmissionsStatusBadge label={job.status} tone={toneForStatus(job.status)} />
        {job.stuck ? (
          <div className="mt-1 text-[11px] text-[var(--issm-danger)]">Stuck</div>
        ) : null}
      </td>
      <td className="py-2 pr-3 text-[12px]">{job.bucket}</td>
      <td className="py-2 pr-3 tabular-nums text-[12px]">{job.attempt_count}</td>
      <td className="py-2 pr-3 text-[12px] text-[var(--issm-muted)]">
        {job.last_error_category ?? "—"}
        {job.last_error_message ? (
          <div className="max-w-[220px] truncate" title={job.last_error_message}>
            {job.last_error_message}
          </div>
        ) : null}
      </td>
      <td className="py-2">
        <div className="flex flex-wrap gap-2">
          {job.retryEligible ? (
            <form data-issm-confirm="save" action={retryAction}>
              <input type="hidden" name="jobId" value={job.id} />
              <Button type="submit" size="sm" variant="outline" disabled={retryPending} loading={retryPending} loadingLabel="…">
                Retry
              </Button>
            </form>
          ) : null}
          {job.status === "PENDING" ? (
            <form data-issm-confirm="save" action={cancelAction}>
              <input type="hidden" name="jobId" value={job.id} />
              <Button type="submit" size="sm" variant="outline" disabled={cancelPending} loading={cancelPending} loadingLabel="…">
                Cancel
              </Button>
            </form>
          ) : null}
          {!job.retryEligible && job.status !== "PENDING" ? (
            <span className="text-[11px] text-[var(--issm-muted)]">
              {job.retryBlockReason ?? "—"}
            </span>
          ) : null}
        </div>
        {retryResult && !retryResult.ok ? (
          <p className="mt-1 text-xs text-[var(--issm-danger)]">{retryResult.message}</p>
        ) : null}
        {cancelResult && !cancelResult.ok ? (
          <p className="mt-1 text-xs text-[var(--issm-danger)]">{cancelResult.message}</p>
        ) : null}
      </td>
    </tr>
  );
}

function WebhookRow({ row }: { row: WhatsAppOpsWebhookView }) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) =>
      replayWhatsAppWebhookEventAction(formData),
    null,
  );
  useActionResultToast(result);
  return (
    <tr className="border-b border-[var(--issm-line)] align-top">
      <td className="py-2 pr-3 text-[12px]">
        {formatDateTime(row.received_at)}
        {row.backlogged ? (
          <div className="text-[11px] text-[var(--issm-danger)]">Backlogged</div>
        ) : null}
      </td>
      <td className="py-2 pr-3">
        <AdmissionsStatusBadge
          label={row.process_status}
          tone={
            row.process_status === "FAILED"
              ? "danger"
              : row.process_status === "PROCESSED"
                ? "success"
                : "info"
          }
        />
      </td>
      <td className="py-2 pr-3 text-[12px]">
        in {row.inbound_count} / st {row.status_count} / replay {row.replay_count}
      </td>
      <td className="py-2 pr-3 text-[12px] text-[var(--issm-muted)]">
        {row.error_summary ?? "—"}
      </td>
      <td className="py-2">
        {row.hasSanitizedEnvelope && ["FAILED", "PROCESSED", "PENDING"].includes(row.process_status) ? (
          <form data-issm-confirm="save" action={action}>
            <input type="hidden" name="eventId" value={row.id} />
            <Button type="submit" size="sm" variant="outline" disabled={pending} loading={pending} loadingLabel="…">
              Safe replay
            </Button>
          </form>
        ) : (
          <span className="text-[11px] text-[var(--issm-muted)]">
            {row.hasSanitizedEnvelope ? "—" : "No persisted envelope"}
          </span>
        )}
        {result ? (
          <p
            className={`mt-1 text-xs ${result.ok ? "text-[var(--issm-muted)]" : "text-[var(--issm-danger)]"}`}
          >
            {result.message}
          </p>
        ) : null}
      </td>
    </tr>
  );
}
