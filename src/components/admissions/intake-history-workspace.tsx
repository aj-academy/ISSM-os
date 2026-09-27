"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  ADMISSIONS_REPORT_DATE_PRESETS,
  ADMISSIONS_REPORT_DATE_PRESET_LABELS,
  type AdmissionsReportDatePreset,
} from "@/lib/admissions/reporting-filters";
import { describeIntakeReceiptDisposition } from "@/lib/admissions/intake-policy";
import { retryIntakeEventAction } from "@/server/actions/admissions-integrations";
import {
  ADMISSION_INTEGRATION_PROVIDER_LABELS,
  ADMISSION_INTEGRATION_PROVIDERS,
  ADMISSION_INTAKE_RESULT_LABELS,
  ADMISSION_INTAKE_RESULTS,
  type AdmissionIntakeResultCode,
  type AdmissionIntegrationIntakeEvent,
  type AdmissionIntegrationProvider,
} from "@/types/admissions";

const BASE = "/admissions/integrations/history";

const INTAKE_DATE_PRESETS = ADMISSIONS_REPORT_DATE_PRESETS.filter(
  (preset) => preset !== "PREVIOUS_MONTH",
);

function toneForResult(result: string) {
  switch (result) {
    case "CREATED":
    case "SUCCESS_BATCH":
      return "success" as const;
    case "DUPLICATE":
    case "RECEIVED":
    case "PROCESSING":
      return "info" as const;
    case "AMBIGUOUS_DUPLICATE":
    case "INVALID":
    case "FAILED":
    case "RATE_LIMITED":
      return "warning" as const;
    case "TEST_EVENT":
      return "neutral" as const;
    default:
      return "danger" as const;
  }
}

function resultLabel(result: string) {
  return ADMISSION_INTAKE_RESULT_LABELS[result as AdmissionIntakeResultCode] ?? result;
}

/** Monitor summary states — receipts, not leads. */
const MONITOR_STATES: Array<{ label: string; results: string[] }> = [
  { label: "Received", results: ["RECEIVED"] },
  { label: "Processing", results: ["PROCESSING"] },
  { label: "Created", results: ["CREATED"] },
  { label: "Duplicate", results: ["DUPLICATE"] },
  { label: "Needs Review", results: ["AMBIGUOUS_DUPLICATE"] },
  { label: "Invalid", results: ["INVALID"] },
  { label: "Provider Error", results: ["PROVIDER_ERROR", "FAILED"] },
  { label: "Auth Error", results: ["AUTH_ERROR"] },
  { label: "Rate Limited", results: ["RATE_LIMITED"] },
  { label: "Permanent Failure", results: ["PERMANENT_FAILURE"] },
];

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isRetryable(event: AdmissionIntegrationIntakeEvent) {
  return (
    describeIntakeReceiptDisposition(
      {
        result: event.result,
        retry_eligible: event.retry_eligible === true,
        attempt_number: event.attempt_number ?? 0,
        last_attempt_at: event.last_attempt_at ?? null,
      },
      { manual: true },
    ) === "CLAIMABLE"
  );
}

function externalReference(event: AdmissionIntegrationIntakeEvent) {
  return event.external_lead_id ?? "—";
}

export function AdmissionsIntakeHistoryWorkspace({
  events,
  filters,
  configured,
  loadError,
  roleLabel,
}: {
  events: AdmissionIntegrationIntakeEvent[];
  filters: {
    provider: string;
    status: string;
    integrationId: string;
    datePreset: AdmissionsReportDatePreset;
    from: string;
    to: string;
    needsReview: boolean;
  };
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();
  const [retryResult, retryAction, retryPending] = useActionState(
    async (_prev: { ok: boolean; message: string } | null, formData: FormData) => {
      const result = await retryIntakeEventAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">Data Intake Monitor · {roleLabel}</p>
        <Button asChild size="sm" variant="outline">
          <Link href="/admissions/integrations">Back to Integrations</Link>
        </Button>
      </div>

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect Supabase before viewing intake history."
        />
      ) : null}
      {loadError ? (
        <AdmissionsEmptyState title="Unable to load history" description={loadError} />
      ) : null}

      <AdmissionsSectionCard title="Filters">
        <AdmissionsFilterBar>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              const params = new URLSearchParams();
              const provider = String(formData.get("provider") ?? "");
              const status = String(formData.get("status") ?? "");
              const integrationId = String(formData.get("integrationId") ?? "");
              const datePreset = String(formData.get("datePreset") ?? "LAST_7_DAYS");
              const from = String(formData.get("from") ?? "");
              const to = String(formData.get("to") ?? "");
              const needsReview = formData.get("needsReview") === "on";
              if (provider) params.set("provider", provider);
              if (status) params.set("status", status);
              if (integrationId) params.set("integrationId", integrationId);
              if (datePreset) params.set("datePreset", datePreset);
              if (datePreset === "CUSTOM") {
                if (from) params.set("from", from);
                if (to) params.set("to", to);
              }
              if (needsReview) params.set("needsReview", "1");
              router.push(`${BASE}?${params.toString()}`);
            }}
          >
            <select
              name="datePreset"
              defaultValue={filters.datePreset}
              className="h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
            >
              {INTAKE_DATE_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {ADMISSIONS_REPORT_DATE_PRESET_LABELS[preset]}
                </option>
              ))}
            </select>
            <Input
              name="from"
              type="date"
              defaultValue={filters.from}
              className="h-9 w-auto"
              aria-label="Custom from date"
            />
            <Input
              name="to"
              type="date"
              defaultValue={filters.to}
              className="h-9 w-auto"
              aria-label="Custom to date"
            />
            <select
              name="provider"
              defaultValue={filters.provider}
              className="h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
            >
              <option value="">All providers</option>
              {ADMISSION_INTEGRATION_PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {ADMISSION_INTEGRATION_PROVIDER_LABELS[provider as AdmissionIntegrationProvider]}
                </option>
              ))}
              <option value="MANUAL_IMPORT">Manual Import</option>
            </select>
            <select
              name="status"
              defaultValue={filters.status}
              className="h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
            >
              <option value="">All results</option>
              {ADMISSION_INTAKE_RESULTS.map((result) => (
                <option key={result} value={result}>
                  {resultLabel(result)}
                </option>
              ))}
            </select>
            <input
              name="integrationId"
              placeholder="Integration ID"
              defaultValue={filters.integrationId}
              className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm"
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="needsReview"
                defaultChecked={filters.needsReview}
              />
              Needs review
            </label>
            <Button type="submit" size="sm">
              Apply
            </Button>
          </form>
        </AdmissionsFilterBar>
      </AdmissionsSectionCard>

      {retryResult ? (
        <p
          className={`text-sm ${retryResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}
          role="status"
        >
          {retryResult.message}
        </p>
      ) : null}

      {events.length > 0 ? (
        <AdmissionsSectionCard
          title="Receipt states"
          description="Counts of provider receipts in the current view. Receipts are not leads — only Created receipts produced a new lead."
        >
          <div className="flex flex-wrap gap-2 text-sm">
            {MONITOR_STATES.map((state) => {
              const count = events.filter((event) => state.results.includes(event.result)).length;
              return (
                <span
                  key={state.label}
                  className="rounded border border-[var(--issm-line)] px-2 py-1"
                >
                  {state.label}: <span className="font-semibold">{count}</span>
                </span>
              );
            })}
          </div>
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard title="Intake events" description={`${events.length} event(s)`}>
        {events.length === 0 ? (
          <AdmissionsEmptyState
            title="No intake events"
            description="Webhook, API, sheet, and import intake attempts will appear here."
          />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Received</th>
                <th className="px-2 py-2 font-semibold">Provider</th>
                <th className="px-2 py-2 font-semibold">Integration</th>
                <th className="px-2 py-2 font-semibold">External ref</th>
                <th className="px-2 py-2 font-semibold">Form / Campaign</th>
                <th className="px-2 py-2 font-semibold">Result</th>
                <th className="px-2 py-2 font-semibold">Attempts</th>
                <th className="px-2 py-2 font-semibold">Last attempt</th>
                <th className="px-2 py-2 font-semibold">Lead</th>
                <th className="px-2 py-2 font-semibold">Reason</th>
                <th className="px-2 py-2 font-semibold">Assignment</th>
                <th className="px-2 py-2 font-semibold">Retry</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3">{formatDateTime(event.received_at)}</td>
                  <td className="px-2 py-3">{event.provider}</td>
                  <td className="px-2 py-3 font-mono text-xs">
                    {event.integration_id ? event.integration_id.slice(0, 8) : "—"}
                  </td>
                  <td className="px-2 py-3 font-mono text-xs">{externalReference(event)}</td>
                  <td className="px-2 py-3">{event.form_or_campaign ?? "—"}</td>
                  <td className="px-2 py-3">
                    <div className="flex flex-wrap items-center gap-1">
                      <AdmissionsStatusBadge
                        label={resultLabel(event.result)}
                        tone={toneForResult(event.result)}
                      />
                      {event.needs_review && event.result !== "AMBIGUOUS_DUPLICATE" ? (
                        <AdmissionsStatusBadge label="NEEDS REVIEW" tone="warning" />
                      ) : null}
                    </div>
                  </td>
                  <td className="px-2 py-3">{event.attempt_number ?? 0}</td>
                  <td className="px-2 py-3">{formatDateTime(event.last_attempt_at)}</td>
                  <td className="px-2 py-3">
                    {event.lead_id || event.existing_lead_id ? (
                      <Link
                        className="text-[var(--issm-blue)] underline"
                        href={`/admissions/leads/${event.lead_id ?? event.existing_lead_id}`}
                      >
                        {(event.lead_id ?? event.existing_lead_id ?? "").slice(0, 8)}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-2 py-3">{event.error_summary ?? "—"}</td>
                  <td className="px-2 py-3">
                    {event.assignment_mode
                      ? `${event.assignment_mode}${event.assigned_to_user_id ? ` → ${event.assigned_to_user_id.slice(0, 8)}` : ""}`
                      : "—"}
                  </td>
                  <td className="px-2 py-3">
                    {isRetryable(event) ? (
                      <form action={retryAction}>
                        <input type="hidden" name="eventId" value={event.id} />
                        <Button type="submit" size="sm" variant="outline" disabled={retryPending}>
                          Retry
                        </Button>
                      </form>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
