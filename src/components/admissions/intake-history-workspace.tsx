"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  ADMISSION_INTEGRATION_PROVIDER_LABELS,
  ADMISSION_INTEGRATION_PROVIDERS,
  ADMISSION_INTAKE_RESULTS,
  type AdmissionIntegrationIntakeEvent,
  type AdmissionIntegrationProvider,
} from "@/types/admissions";

const BASE = "/admissions/integrations/history";

function toneForResult(result: string) {
  switch (result) {
    case "CREATED":
    case "SUCCESS_BATCH":
      return "success" as const;
    case "DUPLICATE":
      return "info" as const;
    case "INVALID":
      return "warning" as const;
    default:
      return "danger" as const;
  }
}

function formatDateTime(value: string) {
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
  };
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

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
              if (provider) params.set("provider", provider);
              if (status) params.set("status", status);
              if (integrationId) params.set("integrationId", integrationId);
              router.push(`${BASE}?${params.toString()}`);
            }}
          >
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
                  {result}
                </option>
              ))}
            </select>
            <input
              name="integrationId"
              placeholder="Integration ID"
              defaultValue={filters.integrationId}
              className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm"
            />
            <Button type="submit" size="sm">
              Apply
            </Button>
          </form>
        </AdmissionsFilterBar>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Intake events" description={`${events.length} recent event(s)`}>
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
                <th className="px-2 py-2 font-semibold">Form / Campaign</th>
                <th className="px-2 py-2 font-semibold">Result</th>
                <th className="px-2 py-2 font-semibold">Lead</th>
                <th className="px-2 py-2 font-semibold">Reason</th>
                <th className="px-2 py-2 font-semibold">Assignment</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3">{formatDateTime(event.received_at)}</td>
                  <td className="px-2 py-3">{event.provider}</td>
                  <td className="px-2 py-3">{event.form_or_campaign ?? "—"}</td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge
                      label={event.result}
                      tone={toneForResult(event.result)}
                    />
                  </td>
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
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
