"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  FieldMappingEditor,
  IntegrationConnectionPanel,
  type IntegrationFieldMapping,
} from "@/components/admissions/integration-connection-panel";
import { IntegrationProviderIcon } from "@/components/admissions/integration-provider-icon";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  AdmissionsTabs,
  type AdmissionsTabItem,
} from "@/components/admissions/ui";
import {
  deriveHubCardStatus,
  formatRelativeActivity,
  hubCardCta,
} from "@/lib/admissions/integration-hub-status";
import {
  mapIntakeResultToPublicStatus,
  type IntegrationHubProviderDefinition,
  type VendorReceiptPublicStatus,
} from "@/lib/admissions/integration-hub-catalog";
import {
  createPortalConnectionAction,
  processShikshaTestLeadAction,
  retryVendorAcknowledgementAction,
  saveProgrammeMappingAction,
  type AdmissionsIntegrationActionResult,
} from "@/server/actions/admissions-integrations";
import type { AdmissionIntegrationPublic } from "@/server/services/admissions/integrations";
import {
  ADMISSION_PORTAL_PROVIDERS,
  type AdmissionIntegrationIntakeEvent,
  type AdmissionPortalProvider,
} from "@/types/admissions";

const PUBLIC_STATUS_LABELS: Record<VendorReceiptPublicStatus, string> = {
  NEW_LEAD_CREATED: "New Lead",
  MATCHED_EXISTING: "Existing Match",
  NEEDS_REVIEW: "Needs Review",
  REJECTED_INVALID: "Rejected",
  FAILED: "Failed",
  RECEIVED: "Received",
  PROCESSING: "Processing",
};

export type ProgrammeMappingRow = {
  id?: string;
  external_value: string;
  programme_id: string | null;
  admission_program_offering_id?: string | null;
  default_source?: string | null;
};

export type ProgrammeOption = {
  id: string;
  name: string;
  code: string;
};

type SubmissionFilter = "ALL" | "NEW" | "EXISTING" | "REVIEW" | "REJECTED" | "FAILED";

function isPortalProviderKey(key: string): key is AdmissionPortalProvider {
  return (ADMISSION_PORTAL_PROVIDERS as readonly string[]).includes(key);
}

function tabLabel(id: string) {
  return id
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function toneForPublicStatus(status: VendorReceiptPublicStatus) {
  switch (status) {
    case "NEW_LEAD_CREATED":
      return "success" as const;
    case "MATCHED_EXISTING":
    case "RECEIVED":
    case "PROCESSING":
      return "info" as const;
    case "NEEDS_REVIEW":
      return "warning" as const;
    case "REJECTED_INVALID":
    case "FAILED":
      return "danger" as const;
    default:
      return "neutral" as const;
  }
}

function toneForHubStatus(status: string) {
  switch (status) {
    case "CONNECTED":
      return "success" as const;
    case "NEEDS_ATTENTION":
    case "ERROR":
      return status === "ERROR" ? ("danger" as const) : ("warning" as const);
    case "COMING_SOON":
      return "info" as const;
    default:
      return "neutral" as const;
  }
}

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

function isSameLocalDay(iso: string, now = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function receiptDisplay(event: AdmissionIntegrationIntakeEvent) {
  const withCode = event as AdmissionIntegrationIntakeEvent & {
    receipt_code?: string | null;
  };
  if (withCode.receipt_code && String(withCode.receipt_code).trim()) {
    return String(withCode.receipt_code);
  }
  const fromRef = event.receipt_ref?.receipt_code;
  if (typeof fromRef === "string" && fromRef.trim()) return fromRef;
  return event.id.slice(0, 8);
}

function candidateFromEvent(event: AdmissionIntegrationIntakeEvent) {
  const payload = event.safe_retry_payload ?? {};
  const first = String(payload.first_name ?? payload.firstName ?? "").trim();
  const last = String(payload.last_name ?? payload.lastName ?? "").trim();
  const full = String(payload.full_name ?? payload.candidate_name ?? "").trim();
  const name = [first, last].filter(Boolean).join(" ") || full;
  return name || "—";
}

function matchesSubmissionFilter(
  event: AdmissionIntegrationIntakeEvent,
  filter: SubmissionFilter,
) {
  if (filter === "ALL") return true;
  const publicStatus = mapIntakeResultToPublicStatus(event.result);
  switch (filter) {
    case "NEW":
      return publicStatus === "NEW_LEAD_CREATED";
    case "EXISTING":
      return publicStatus === "MATCHED_EXISTING";
    case "REVIEW":
      return publicStatus === "NEEDS_REVIEW" || Boolean(event.needs_review);
    case "REJECTED":
      return publicStatus === "REJECTED_INVALID";
    case "FAILED":
      return publicStatus === "FAILED";
    default:
      return true;
  }
}

function connectionHealthLabel(summaryStatus: string, hasConnection: boolean) {
  if (!hasConnection) return { label: "No connection", tone: "neutral" as const };
  switch (summaryStatus) {
    case "CONNECTED":
      return { label: "Connection Healthy", tone: "success" as const };
    case "NEEDS_ATTENTION":
    case "ERROR":
      return {
        label: summaryStatus === "ERROR" ? "Connection Error" : "Needs Attention",
        tone: summaryStatus === "ERROR" ? ("danger" as const) : ("warning" as const),
      };
    case "DISABLED":
      return { label: "Connection Disabled", tone: "neutral" as const };
    default:
      return { label: "Not Connected", tone: "neutral" as const };
  }
}

function ComingSoonPanel({ provider }: { provider: IntegrationHubProviderDefinition }) {
  return (
    <AdmissionsEmptyState
      title={`${provider.name} is coming soon`}
      description="This connector is listed in the Integration Hub but is not implemented yet. It is not connected and cannot receive leads until a future release activates it."
    />
  );
}

function NotImplementedPanel({ provider }: { provider: IntegrationHubProviderDefinition }) {
  return (
    <AdmissionsEmptyState
      title={`${provider.name} is not connected yet`}
      description="A connector definition exists, but live intake for this provider has not been implemented in this environment. Status will remain Not Connected until configuration and processing are available — it will never be shown as Connected prematurely."
    />
  );
}

function PlaceholderTab({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <AdmissionsSectionCard title={title} description={description} inset>
      <p className="m-0 text-sm text-[var(--issm-muted)]">
        This section is reserved for future configuration. No settings are active here yet.
      </p>
    </AdmissionsSectionCard>
  );
}

function TodayMetrics({ events }: { events: AdmissionIntegrationIntakeEvent[] }) {
  const today = events.filter((event) => isSameLocalDay(event.received_at));
  const received = today.length;
  let newLeads = 0;
  let existingMatches = 0;
  let needsReview = 0;
  let failed = 0;

  for (const event of today) {
    const publicStatus = mapIntakeResultToPublicStatus(event.result);
    if (publicStatus === "NEW_LEAD_CREATED") newLeads += 1;
    else if (publicStatus === "MATCHED_EXISTING") existingMatches += 1;
    else if (publicStatus === "NEEDS_REVIEW" || event.needs_review) needsReview += 1;
    else if (publicStatus === "FAILED" || publicStatus === "REJECTED_INVALID") failed += 1;
  }

  const items = [
    { label: "Received", value: received },
    { label: "New Leads", value: newLeads },
    { label: "Existing Matches", value: existingMatches },
    { label: "Needs Review", value: needsReview },
    { label: "Failed", value: failed },
  ];

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-center"
        >
          <p className="m-0 text-xl font-bold text-[var(--issm-ink)]">{item.value}</p>
          <p className="m-0 text-[11px] text-[var(--issm-muted)]">{item.label}</p>
        </div>
      ))}
    </div>
  );
}

function AddPortalConnectionForm({
  provider,
  canConfigure,
}: {
  provider: AdmissionPortalProvider;
  canConfigure: boolean;
}) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      createPortalConnectionAction(formData),
    null,
  );

  if (!canConfigure) {
    return (
      <p className="m-0 text-sm text-[var(--issm-muted)]">
        Ask an Admissions Admin to add a connection for this portal.
      </p>
    );
  }

  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="provider" value={provider} />
      <label className="flex min-w-[220px] flex-col gap-1 text-xs text-[var(--issm-muted)]">
        Display name
        <input
          name="displayName"
          required
          placeholder="e.g. Shiksha MBA campaign"
          className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm text-[var(--issm-ink)]"
        />
      </label>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Adding…" : "Add connection"}
      </Button>
      {result ? (
        <span className={`text-xs ${result.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
          {result.message}
        </span>
      ) : null}
    </form>
  );
}

function ShikshaTestLeadForm({
  integrations,
  canConfigure,
}: {
  integrations: AdmissionIntegrationPublic[];
  canConfigure: boolean;
}) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      processShikshaTestLeadAction(formData),
    null,
  );
  const defaultPayload = `{
  "external_lead_id": "shiksha-test-001",
  "candidate_name": "Test Candidate",
  "mobile": "9999999999",
  "email": "test@example.com",
  "course_name": "MBA",
  "city": "Mumbai",
  "campaign": "mock-fixture"
}`;

  if (!canConfigure || integrations.length === 0) return null;

  return (
    <AdmissionsSectionCard
      title="Test Lead (mock fixture)"
      description="Processes a documented mock payload. Does not call any live Shiksha endpoint."
    >
      <form action={action} className="space-y-2">
        <label className="flex flex-col gap-1 text-xs text-[var(--issm-muted)]">
          Connection
          <select
            name="integrationId"
            className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm text-[var(--issm-ink)]"
            defaultValue={integrations[0]?.id}
          >
            {integrations.map((row) => (
              <option key={row.id} value={row.id}>
                {row.display_name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-[var(--issm-muted)]">
          Mock fixture JSON
          <textarea
            name="payloadJson"
            rows={8}
            defaultValue={defaultPayload}
            className="rounded border border-[var(--issm-border)] px-2 py-1 font-mono text-xs text-[var(--issm-ink)]"
          />
        </label>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Processing…" : "Process Test Lead"}
        </Button>
        {result ? (
          <p className={`m-0 text-xs ${result.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
            {result.message}
          </p>
        ) : null}
      </form>
    </AdmissionsSectionCard>
  );
}

function ProgrammeMappingEditor({
  integrations,
  programmeMappings,
  programmes,
  canConfigure,
}: {
  integrations: AdmissionIntegrationPublic[];
  programmeMappings: Record<string, ProgrammeMappingRow[]>;
  programmes: ProgrammeOption[];
  canConfigure: boolean;
}) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      saveProgrammeMappingAction(formData),
    null,
  );
  const primaryId = integrations[0]?.id ?? "";

  if (integrations.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No connection yet"
        description="Add a connection before mapping vendor programme values."
      />
    );
  }

  return (
    <div className="space-y-4">
      {integrations.map((integration) => {
        const rows = programmeMappings[integration.id] ?? [];
        return (
          <AdmissionsSectionCard
            key={integration.id}
            title={`Programme mapping — ${integration.display_name}`}
            description="Map vendor course / programme values to ISSM programmes."
          >
            {rows.length > 0 ? (
              <div className="mb-3 overflow-x-auto rounded-lg border border-[var(--issm-line)]">
                <table className="min-w-full border-collapse text-left text-sm">
                  <thead className="bg-[var(--issm-surface-muted)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">External value</th>
                      <th className="px-3 py-2 font-semibold">Programme id</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={`${row.external_value}-${row.programme_id ?? ""}`}
                        className="border-t border-[var(--issm-line)]"
                      >
                        <td className="px-3 py-2">{row.external_value}</td>
                        <td className="px-3 py-2 font-mono text-xs text-[var(--issm-muted)]">
                          {row.programme_id ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="m-0 mb-3 text-sm text-[var(--issm-muted)]">No mappings saved yet.</p>
            )}

            {canConfigure ? (
              <form action={action} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="integrationId" value={integration.id || primaryId} />
                <label className="flex min-w-[180px] flex-col gap-1 text-xs text-[var(--issm-muted)]">
                  External value
                  <input
                    name="externalValue"
                    required
                    placeholder="e.g. MBA"
                    className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm text-[var(--issm-ink)]"
                  />
                </label>
                {programmes.length > 0 ? (
                  <label className="flex min-w-[220px] flex-col gap-1 text-xs text-[var(--issm-muted)]">
                    Programme
                    <select
                      name="programmeId"
                      required
                      className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm text-[var(--issm-ink)]"
                      defaultValue=""
                    >
                      <option value="" disabled>
                        Select programme
                      </option>
                      {programmes.map((programme) => (
                        <option key={programme.id} value={programme.id}>
                          {programme.code} — {programme.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="flex min-w-[220px] flex-col gap-1 text-xs text-[var(--issm-muted)]">
                    Programme id
                    <input
                      name="programmeId"
                      required
                      placeholder="Programme UUID"
                      className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm text-[var(--issm-ink)]"
                    />
                  </label>
                )}
                <Button type="submit" size="sm" disabled={pending}>
                  {pending ? "Saving…" : "Save mapping"}
                </Button>
              </form>
            ) : null}
          </AdmissionsSectionCard>
        );
      })}
      {result ? (
        <p className={`m-0 text-xs ${result.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}>
          {result.message}
        </p>
      ) : null}
    </div>
  );
}

function SubmissionsTable({
  events,
  showFilters = false,
}: {
  events: AdmissionIntegrationIntakeEvent[];
  showFilters?: boolean;
}) {
  const [filter, setFilter] = useState<SubmissionFilter>("ALL");
  const filtered = useMemo(
    () => events.filter((event) => matchesSubmissionFilter(event, filter)),
    [events, filter],
  );

  const filterItems: Array<{ id: SubmissionFilter; label: string }> = [
    { id: "ALL", label: "All" },
    { id: "NEW", label: "New" },
    { id: "EXISTING", label: "Existing" },
    { id: "REVIEW", label: "Review" },
    { id: "REJECTED", label: "Rejected" },
    { id: "FAILED", label: "Failed" },
  ];

  if (events.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No submissions yet"
        description="Intake events for this provider will appear here once leads are received."
      />
    );
  }

  return (
    <div className="space-y-3">
      {showFilters ? (
        <div className="flex flex-wrap gap-1">
          {filterItems.map((item) => (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={filter === item.id ? "default" : "outline"}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      ) : null}
      {filtered.length === 0 ? (
        <AdmissionsEmptyState
          title="No matching submissions"
          description="Try another filter to see intake events for this provider."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--issm-line)]">
          <table className="min-w-full border-collapse text-left text-sm">
            <thead className="bg-[var(--issm-surface-muted)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-3 py-2 font-semibold">Receipt</th>
                <th className="px-3 py-2 font-semibold">Candidate</th>
                <th className="px-3 py-2 font-semibold">Received</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 font-semibold">External ref</th>
                <th className="px-3 py-2 font-semibold">Campaign</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((event) => {
                const publicStatus = mapIntakeResultToPublicStatus(event.result);
                return (
                  <tr key={event.id} className="border-t border-[var(--issm-line)]">
                    <td className="px-3 py-2 font-mono text-xs">{receiptDisplay(event)}</td>
                    <td className="px-3 py-2">{candidateFromEvent(event)}</td>
                    <td className="px-3 py-2 text-[var(--issm-muted)]">
                      {formatDateTime(event.received_at)}
                    </td>
                    <td className="px-3 py-2">
                      <AdmissionsStatusBadge
                        label={PUBLIC_STATUS_LABELS[publicStatus]}
                        tone={toneForPublicStatus(publicStatus)}
                      />
                    </td>
                    <td className="px-3 py-2 text-[var(--issm-muted)]">
                      {event.external_lead_id ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[var(--issm-muted)]">
                      {event.form_or_campaign ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AcknowledgementsPanel({
  provider,
  events,
  canConfigure,
}: {
  provider: IntegrationHubProviderDefinition;
  events: AdmissionIntegrationIntakeEvent[];
  canConfigure: boolean;
}) {
  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsIntegrationActionResult | null, formData: FormData) =>
      retryVendorAcknowledgementAction(formData),
    null,
  );
  const ackEvents = events.filter(
    (event) => event.acknowledgement_status != null && String(event.acknowledgement_status).trim(),
  );

  return (
    <div className="space-y-4">
      <AdmissionsSectionCard
        title="Vendor acknowledgements"
        description="Receipt responses returned to the sending portal or partner API."
      >
        <div className="space-y-2 text-sm text-[var(--issm-muted)]">
          <p className="m-0">
            When {provider.name} submissions are processed, ISSM can return a privacy-safe
            acknowledgement with a receipt id and public status (new lead, existing match, needs
            review, rejected, or failed). Acknowledgements never expose counsellor assignment,
            internal journey state, or other vendors.
          </p>
          <p className="m-0">
            Retrying a failed acknowledgement is an Admin / lead-ops action and re-queues the same
            acknowledgement record (it does not send a duplicate CRM update).
          </p>
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Recent acknowledgement status"
        description="From intake events that recorded an acknowledgement_status."
      >
        {ackEvents.length === 0 ? (
          <AdmissionsEmptyState
            title="No acknowledgement activity yet"
            description="Statuses appear here after vendor receipts are queued or sent."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--issm-line)]">
            <table className="min-w-full border-collapse text-left text-sm">
              <thead className="bg-[var(--issm-surface-muted)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Receipt</th>
                  <th className="px-3 py-2 font-semibold">Ack status</th>
                  <th className="px-3 py-2 font-semibold">Intake status</th>
                  <th className="px-3 py-2 font-semibold">Received</th>
                </tr>
              </thead>
              <tbody>
                {ackEvents.map((event) => {
                  const publicStatus = mapIntakeResultToPublicStatus(event.result);
                  return (
                    <tr key={event.id} className="border-t border-[var(--issm-line)]">
                      <td className="px-3 py-2 font-mono text-xs">{receiptDisplay(event)}</td>
                      <td className="px-3 py-2">{event.acknowledgement_status}</td>
                      <td className="px-3 py-2">
                        <AdmissionsStatusBadge
                          label={PUBLIC_STATUS_LABELS[publicStatus]}
                          tone={toneForPublicStatus(publicStatus)}
                        />
                      </td>
                      <td className="px-3 py-2 text-[var(--issm-muted)]">
                        {formatDateTime(event.received_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdmissionsSectionCard>

      {canConfigure ? (
        <AdmissionsSectionCard
          title="Retry acknowledgement"
          description="Admin action — provide the acknowledgement record id to re-queue a FAILED delivery."
        >
          <form action={action} className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-[260px] flex-col gap-1 text-xs text-[var(--issm-muted)]">
              Acknowledgement id
              <input
                name="acknowledgementId"
                required
                placeholder="acknowledgement UUID"
                className="h-9 rounded border border-[var(--issm-border)] px-2 text-sm text-[var(--issm-ink)]"
              />
            </label>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Retrying…" : "Retry acknowledgement"}
            </Button>
            {result ? (
              <span
                className={`text-xs ${result.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}
              >
                {result.message}
              </span>
            ) : null}
          </form>
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}

export function AdmissionsIntegrationDetailWorkspace({
  provider,
  integrations,
  fieldMappings,
  programmeMappings = {},
  programmes = [],
  recentEvents,
  canConfigure,
  configured,
}: {
  provider: IntegrationHubProviderDefinition;
  integrations: AdmissionIntegrationPublic[];
  fieldMappings: Record<string, IntegrationFieldMapping[]>;
  programmeMappings?: Record<string, ProgrammeMappingRow[]>;
  programmes?: ProgrammeOption[];
  recentEvents: AdmissionIntegrationIntakeEvent[];
  canConfigure: boolean;
  configured: boolean;
}) {
  const providerIntegrations = integrations.filter(
    (row) => provider.dbProvider != null && row.provider === provider.dbProvider,
  );
  const primary = providerIntegrations[0] ?? null;
  const summary = deriveHubCardStatus(provider, integrations);
  const activity = formatRelativeActivity(summary.lastActivityAt);
  const cta = hubCardCta(summary.status);
  const portalKey = isPortalProviderKey(provider.key) ? provider.key : null;
  const isShiksha = provider.key === "SHIKSHA";
  const configurable =
    !provider.comingSoon && (provider.implemented || portalKey != null);
  const leadsToday = recentEvents.filter((event) => isSameLocalDay(event.received_at)).length;
  const connectionHealth = connectionHealthLabel(
    summary.status,
    providerIntegrations.length > 0,
  );

  const connectionContent =
    !configured ? (
      <AdmissionsEmptyState
        title="Database is not configured"
        description="Connect Supabase before configuring this provider."
      />
    ) : provider.comingSoon ? (
      <ComingSoonPanel provider={provider} />
    ) : !configurable ? (
      <NotImplementedPanel provider={provider} />
    ) : (
      <div className="space-y-4">
        {isShiksha ? (
          <div
            role="status"
            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
          >
            Live Shiksha API is blocked pending official specification. Test Lead uses mock
            fixture.
          </div>
        ) : null}

        {portalKey ? (
          <AdmissionsSectionCard
            title="Add connection"
            description="Create a named portal connection. Credentials are stored separately and never shown again."
          >
            <AddPortalConnectionForm provider={portalKey} canConfigure={canConfigure} />
          </AdmissionsSectionCard>
        ) : null}

        {providerIntegrations.length > 0 ? (
          <div className="space-y-3">
            {providerIntegrations.map((integration) => (
              <IntegrationConnectionPanel
                key={integration.id}
                integration={integration}
                canConfigure={canConfigure}
                fieldMappings={fieldMappings[integration.id] ?? []}
              />
            ))}
          </div>
        ) : (
          <AdmissionsEmptyState
            title="No connection record yet"
            description={
              canConfigure
                ? portalKey
                  ? "Add a connection above to start configuring secrets and mappings."
                  : "Open the Integrations hub and ensure default providers, or create this connector from admin setup, before configuring secrets."
                : "Ask an Admissions Admin to create the provider connection record."
            }
          />
        )}

        {isShiksha ? (
          <ShikshaTestLeadForm
            integrations={providerIntegrations}
            canConfigure={canConfigure}
          />
        ) : null}
      </div>
    );

  const overviewContent = (
    <div className="space-y-4">
      <AdmissionsSectionCard
        title="Connection vs activity"
        description="Connection health is separate from whether leads arrived today."
      >
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg border border-[var(--issm-line)] px-3 py-3">
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Connection
            </p>
            <div className="mt-1">
              <AdmissionsStatusBadge
                label={connectionHealth.label}
                tone={connectionHealth.tone}
              />
            </div>
            <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">
              {providerIntegrations.length} connection
              {providerIntegrations.length === 1 ? "" : "s"}
            </p>
          </div>
          <div className="rounded-lg border border-[var(--issm-line)] px-3 py-3">
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Activity
            </p>
            <p className="m-0 mt-1 font-semibold text-[var(--issm-ink)]">
              {leadsToday === 0
                ? "No leads today"
                : `${leadsToday} lead${leadsToday === 1 ? "" : "s"} today`}
            </p>
            <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">
              Last activity {activity ?? "none yet"}
            </p>
          </div>
        </div>
      </AdmissionsSectionCard>
      <AdmissionsSectionCard
        title="Today"
        description="Counts from intake events received today for this provider."
      >
        <TodayMetrics events={recentEvents} />
      </AdmissionsSectionCard>
      <AdmissionsSectionCard title="Provider summary" description={provider.description}>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Status
            </p>
            <div className="mt-1">
              <AdmissionsStatusBadge
                label={summary.label}
                tone={toneForHubStatus(summary.status)}
              />
            </div>
          </div>
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Last activity
            </p>
            <p className="m-0 mt-1">{activity ?? "No activity yet"}</p>
          </div>
          <div>
            <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Connections
            </p>
            <p className="m-0 mt-1">{summary.connectionCount}</p>
          </div>
        </div>
        {provider.comingSoon || !configurable ? (
          <p className="mt-3 mb-0 text-sm text-[var(--issm-muted)]">
            {provider.comingSoon
              ? "Coming soon — not available for configuration in this release."
              : "Not implemented — connector catalog entry only; do not treat as connected."}
          </p>
        ) : null}
        {isShiksha ? (
          <p className="mt-3 mb-0 text-sm text-amber-900">
            Live Shiksha API is blocked pending official specification. Test Lead uses mock
            fixture.
          </p>
        ) : null}
      </AdmissionsSectionCard>
    </div>
  );

  const fieldMappingContent =
    configurable && providerIntegrations.length > 0 ? (
      <div className="space-y-3">
        {providerIntegrations.map((integration) => (
          <AdmissionsSectionCard
            key={integration.id}
            title={`Field mapping — ${integration.display_name}`}
            description="Map vendor payload fields to ISSM intake fields."
          >
            <FieldMappingEditor
              integrationId={integration.id}
              initialMappings={fieldMappings[integration.id] ?? []}
            />
          </AdmissionsSectionCard>
        ))}
      </div>
    ) : provider.comingSoon ? (
      <ComingSoonPanel provider={provider} />
    ) : !configurable ? (
      <NotImplementedPanel provider={provider} />
    ) : (
      <AdmissionsEmptyState
        title="No connection yet"
        description="Add a connection before editing field mappings."
      />
    );

  const programmeMappingContent =
    configurable ? (
      <ProgrammeMappingEditor
        integrations={providerIntegrations}
        programmeMappings={programmeMappings}
        programmes={programmes}
        canConfigure={canConfigure}
      />
    ) : provider.comingSoon ? (
      <ComingSoonPanel provider={provider} />
    ) : (
      <NotImplementedPanel provider={provider} />
    );

  const tabBuilders: Record<string, () => AdmissionsTabItem["content"]> = {
    overview: () => overviewContent,
    connections: () => connectionContent,
    settings: () => connectionContent,
    "field-mapping": () => fieldMappingContent,
    "programme-mapping": () => programmeMappingContent,
    "lead-rules": () => (
      <PlaceholderTab
        title="Lead rules"
        description="Assignment and routing rules for this source will appear here when available."
      />
    ),
    submissions: () => <SubmissionsTable events={recentEvents} showFilters />,
    "sync-history": () => (
      <AdmissionsSectionCard
        title="Sync history"
        description="Recent intake attempts for this provider."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link
              href={
                primary
                  ? `/admissions/integrations/history?integrationId=${primary.id}`
                  : "/admissions/integrations/history"
              }
            >
              Open Intake Monitor
            </Link>
          </Button>
        }
      >
        <SubmissionsTable events={recentEvents.slice(0, 25)} />
      </AdmissionsSectionCard>
    ),
    errors: () => (
      <SubmissionsTable
        events={recentEvents.filter((event) => {
          const status = mapIntakeResultToPublicStatus(event.result);
          return status === "FAILED" || status === "REJECTED_INVALID" || status === "NEEDS_REVIEW";
        })}
      />
    ),
    acknowledgements: () => (
      <AcknowledgementsPanel
        provider={provider}
        events={recentEvents}
        canConfigure={canConfigure}
      />
    ),
  };

  const tabs: AdmissionsTabItem[] = provider.tabs.map((id) => ({
    id,
    label: tabLabel(id),
    content: (tabBuilders[id] ?? (() => (
      <PlaceholderTab title={tabLabel(id)} description="This tab is not available yet." />
    )))(),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <IntegrationProviderIcon icon={provider.icon} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-lg font-bold text-[var(--issm-ink)]">{provider.name}</h2>
              <AdmissionsStatusBadge
                label={summary.label}
                tone={toneForHubStatus(summary.status)}
              />
            </div>
            <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">{provider.description}</p>
            {activity ? (
              <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">Last activity {activity}</p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/integrations">Back to Integrations</Link>
          </Button>
          {cta.action !== "none" && configurable ? (
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/integrations/history">Intake Monitor</Link>
            </Button>
          ) : null}
        </div>
      </div>

      <AdmissionsTabs tabs={tabs} defaultTabId={provider.tabs[0] ?? "overview"} syncToUrl />
    </div>
  );
}
