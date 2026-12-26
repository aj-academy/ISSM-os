"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useMemo, useState, type ReactNode } from "react";
import { Filter, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { providerKeyToSlug } from "@/lib/admissions/integration-hub-slug";
import {
  ADMISSION_DATE_RANGE_PRESETS,
  ADMISSION_DATE_RANGE_PRESET_LABELS,
  type AdmissionDateRangePreset,
} from "@/lib/admissions/date-range-presets";
import { formatAdmissionClock, formatAdmissionDate, formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  ADMISSION_INTAKE_MONITOR_STATES,
  describeIntakeReceiptDisposition,
} from "@/lib/admissions/intake-policy";
import { retryIntakeEventAction } from "@/server/actions/admissions-integrations";
import {
  ADMISSION_INTEGRATION_PROVIDERS,
  ADMISSION_INTAKE_RESULT_LABELS,
  ADMISSION_INTAKE_RESULTS,
  ADMISSION_PORTAL_PROVIDERS,
  type AdmissionIntakeResultCode,
  type AdmissionIntegrationIntakeEvent,
} from "@/types/admissions";

const BASE = "/admissions/integrations/history";

const PROVIDER_FILTER_OPTIONS = [
  ...ADMISSION_INTEGRATION_PROVIDERS,
  "MANUAL_IMPORT",
  ...ADMISSION_PORTAL_PROVIDERS,
] as const;

const FILTER_PROVIDER_LABELS: Record<string, string> = {
  WEBSITE_API: "Website / API",
  META_LEAD_ADS: "Meta Lead Ads",
  GOOGLE_ADS_LEAD_FORMS: "Google Ads Lead Forms",
  GOOGLE_SHEETS: "Google Sheets",
  MANUAL_IMPORT: "Manual Import",
  SHIKSHA: "Shiksha",
  COLLEGEDUNIA: "Collegedunia",
  CAREERS360: "Careers360",
  COLLEGEDEKHO: "CollegeDekho",
  GETMYUNI: "GetMyUni",
  OTHER_LEAD_SOURCE: "Other Lead Source",
};

const TABLE_PROVIDER_LABELS: Record<string, string> = {
  ...FILTER_PROVIDER_LABELS,
  GOOGLE_ADS_LEAD_FORMS: "Google Ads",
};

type IntegrationOption = { id: string; displayName: string; provider: string };

type AppliedFilters = {
  datePreset: string;
  from: string;
  to: string;
  providers: string[];
  results: string[];
  integrationIds: string[];
  needsReview: boolean;
  search: string;
};

type DraftFilters = Omit<AppliedFilters, "search">;

function datePresetLabel(preset: string) {
  if ((ADMISSION_DATE_RANGE_PRESETS as readonly string[]).includes(preset)) {
    return ADMISSION_DATE_RANGE_PRESET_LABELS[preset as AdmissionDateRangePreset];
  }
  return preset;
}

function providerLabel(provider: string, compact = false) {
  if (compact) return TABLE_PROVIDER_LABELS[provider] ?? provider.replaceAll("_", " ");
  return FILTER_PROVIDER_LABELS[provider] ?? provider.replaceAll("_", " ");
}

function resultLabel(result: string) {
  return ADMISSION_INTAKE_RESULT_LABELS[result as AdmissionIntakeResultCode] ?? result;
}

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

function formatReceived(value: string | null | undefined, timeZone?: string | null) {
  const day = formatAdmissionDate(value, timeZone);
  const time = formatAdmissionClock(value, timeZone);
  if (day === "—" || !time) return null;
  return { day, time };
}

function formatDateTime(value: string | null | undefined, timeZone?: string | null) {
  return formatAdmissionDateTime(value, timeZone);
}

function shortId(value: string) {
  return `${value.slice(0, 8)}...`;
}

function retryDisposition(event: AdmissionIntegrationIntakeEvent, manual: boolean) {
  return describeIntakeReceiptDisposition(
    {
      result: event.result,
      retry_eligible: event.retry_eligible === true,
      attempt_number: event.attempt_number ?? 0,
      last_attempt_at: event.last_attempt_at ?? null,
    },
    { manual },
  );
}

function isRetryable(event: AdmissionIntegrationIntakeEvent) {
  return retryDisposition(event, true) === "CLAIMABLE";
}

function isAutoRetryQueued(event: AdmissionIntegrationIntakeEvent) {
  return event.result !== "RECEIVED" && retryDisposition(event, false) === "CLAIMABLE";
}

function leadIdOf(event: AdmissionIntegrationIntakeEvent) {
  return event.lead_id ?? event.existing_lead_id ?? null;
}

function hrefFor(next: AppliedFilters) {
  const params = new URLSearchParams();
  if (next.datePreset) params.set("datePreset", next.datePreset);
  if (next.datePreset === "CUSTOM") {
    if (next.from) params.set("from", next.from);
    if (next.to) params.set("to", next.to);
  }
  if (next.providers.length) params.set("provider", next.providers.join(","));
  if (next.results.length) params.set("status", next.results.join(","));
  if (next.integrationIds.length) params.set("integrationId", next.integrationIds.join(","));
  if (next.needsReview) params.set("needsReview", "1");
  if (next.search) params.set("search", next.search);
  const qs = params.toString();
  return qs ? `${BASE}?${qs}` : BASE;
}

function draftFromApplied(filters: AppliedFilters): DraftFilters {
  return {
    datePreset: filters.datePreset,
    from: filters.from,
    to: filters.to,
    providers: [...filters.providers],
    results: [...filters.results],
    integrationIds: [...filters.integrationIds],
    needsReview: filters.needsReview,
  };
}

const CLEARED: AppliedFilters = {
  datePreset: "LAST_7_DAYS",
  from: "",
  to: "",
  providers: [],
  results: [],
  integrationIds: [],
  needsReview: false,
  search: "",
};

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function AdmissionsIntakeHistoryWorkspace({
  events,
  filters,
  integrations,
  configured,
  loadError,
  roleLabel,
  timeZone = null,
}: {
  events: AdmissionIntegrationIntakeEvent[];
  filters: AppliedFilters;
  integrations: IntegrationOption[];
  configured: boolean;
  loadError?: string;
  roleLabel: string;
  /** Institution IANA zone. Omitted values display in UTC, never the browser zone. */
  timeZone?: string | null;
}) {
  const router = useRouter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<DraftFilters>(() => draftFromApplied(filters));
  const [draftError, setDraftError] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(filters.search);
  const [details, setDetails] = useState<AdmissionIntegrationIntakeEvent | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);

  const [retryResult, retryAction, retryPending] = useActionState(
    async (_prev: { ok: boolean; message: string } | null, formData: FormData) => {
      const result = await retryIntakeEventAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(retryResult);

  const integrationName = useMemo(() => {
    const map = new Map(integrations.map((row) => [row.id, row.displayName]));
    return (id: string | null) => (id ? map.get(id) || null : null);
  }, [integrations]);

  function openFilters() {
    setDraft(draftFromApplied(filters));
    setDraftError(null);
    setFiltersOpen(true);
  }

  function closeFilters() {
    setFiltersOpen(false);
    setDraft(draftFromApplied(filters));
    setDraftError(null);
  }

  function applyFilters() {
    if (draft.datePreset === "CUSTOM" && (!draft.from || !draft.to)) {
      setDraftError("Choose both From and To dates for a custom range.");
      return;
    }
    setFiltersOpen(false);
    setDraftError(null);
    router.push(hrefFor({ ...draft, search: filters.search }));
  }

  function clearAll() {
    setFiltersOpen(false);
    setSearchDraft("");
    router.push(hrefFor(CLEARED));
  }

  const chips = useMemo(() => {
    const items: Array<{ key: string; label: string; href: string }> = [];
    if (filters.datePreset) {
      const label =
        filters.datePreset === "CUSTOM" && filters.from && filters.to
          ? `${filters.from} – ${filters.to}`
          : datePresetLabel(filters.datePreset);
      items.push({
        key: "date",
        label,
        href: hrefFor({ ...filters, datePreset: "LAST_7_DAYS", from: "", to: "" }),
      });
    }
    for (const provider of filters.providers) {
      items.push({
        key: `p-${provider}`,
        label: providerLabel(provider),
        href: hrefFor({
          ...filters,
          providers: filters.providers.filter((value) => value !== provider),
        }),
      });
    }
    for (const result of filters.results) {
      items.push({
        key: `r-${result}`,
        label: resultLabel(result),
        href: hrefFor({
          ...filters,
          results: filters.results.filter((value) => value !== result),
        }),
      });
    }
    for (const id of filters.integrationIds) {
      items.push({
        key: `i-${id}`,
        label: integrationName(id) ?? "Integration",
        href: hrefFor({
          ...filters,
          integrationIds: filters.integrationIds.filter((value) => value !== id),
        }),
      });
    }
    if (filters.needsReview) {
      items.push({
        key: "review",
        label: "Needs review",
        href: hrefFor({ ...filters, needsReview: false }),
      });
    }
    return items;
  }, [filters, integrationName]);

  const hasActiveFilters =
    chips.some((chip) => chip.key !== "date" || filters.datePreset !== "LAST_7_DAYS") ||
    Boolean(filters.search);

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
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}
      {loadError ? (
        <AdmissionsEmptyState title="Unable to load history" description={loadError} />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant={filtersOpen ? "default" : "outline"} onClick={openFilters}>
          <Filter className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Filter
        </Button>
        {chips.length > 0 ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {chips.map((chip) => (
              <Link
                key={chip.key}
                href={chip.href}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[var(--issm-line)] bg-white px-2.5 text-[11px] font-semibold text-[var(--issm-ink)] no-underline"
              >
                {chip.label}
                <span aria-hidden>×</span>
              </Link>
            ))}
            {hasActiveFilters ? (
              <Button type="button" size="sm" variant="ghost" onClick={clearAll}>
                Clear all
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="flex-1" />
        )}
        <form
          className="ml-auto flex w-full min-w-[12rem] max-w-xs items-center gap-1 sm:w-auto"
          onSubmit={(event) => {
            event.preventDefault();
            router.push(hrefFor({ ...filters, search: searchDraft.trim() }));
          }}
        >
          <label htmlFor="intake-search" className="sr-only">
            Search receipts
          </label>
          <Input
            id="intake-search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Receipt, lead, or reference"
            className="h-9"
          />
          <Button type="submit" size="sm" variant="outline">
            Search
          </Button>
        </form>
      </div>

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
            {ADMISSION_INTAKE_MONITOR_STATES.map((state) => {
              const count = events.filter((event) =>
                (state.results as readonly string[]).includes(event.result),
              ).length;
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
          <>
            <div className="hidden md:block">
              <AdmissionsDataTable>
                <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                  <tr>
                    <th className="px-2 py-2 font-semibold">Received</th>
                    <th className="px-2 py-2 font-semibold">Processed</th>
                    <th className="px-2 py-2 font-semibold">Provider</th>
                    <th className="px-2 py-2 font-semibold">Integration</th>
                    <th className="px-2 py-2 font-semibold">Result</th>
                    <th className="px-2 py-2 font-semibold">Lead ID</th>
                    <th className="px-2 py-2 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((event) => (
                    <IntakeRow
                      key={event.id}
                      event={event}
                      integrationLabel={integrationName(event.integration_id)}
                      timeZone={timeZone}
                      retryAction={retryAction}
                      retryPending={retryPending}
                      menuOpen={menuId === event.id}
                      onToggleMenu={() => setMenuId((current) => (current === event.id ? null : event.id))}
                      onView={() => {
                        setMenuId(null);
                        setDetails(event);
                      }}
                    />
                  ))}
                </tbody>
              </AdmissionsDataTable>
            </div>
            <ul className="m-0 grid gap-2 p-0 md:hidden">
              {events.map((event) => {
                const received = formatReceived(event.received_at, timeZone);
                const processed = formatReceived(event.processed_at, timeZone);
                const leadId = leadIdOf(event);
                return (
                  <li key={event.id} className="list-none rounded-lg border border-[var(--issm-line)] bg-white p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
                          {received ? received.day : "—"}
                        </p>
                        <p className="m-0 text-xs text-[var(--issm-muted)]">
                          Received {received?.time ?? "—"}
                          {processed ? ` · Processed ${processed.time}` : ""}
                        </p>
                      </div>
                      <AdmissionsStatusBadge label={resultLabel(event.result)} tone={toneForResult(event.result)} />
                    </div>
                    <p className="m-0 mt-2 text-sm">{providerLabel(event.provider, true)}</p>
                    <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                      {leadId ? (
                        <Link className="font-mono text-[var(--issm-blue)] underline" href={`/admissions/leads/${leadId}`}>
                          {shortId(leadId)}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </p>
                    <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setDetails(event)}>
                      View Details
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </AdmissionsSectionCard>

      <AdmissionsDrawer
        open={filtersOpen}
        onClose={closeFilters}
        title="Filter"
        description="Filters apply when you confirm."
        footer={
          <>
            <Button type="button" size="sm" variant="outline" onClick={clearAll}>
              Clear All
            </Button>
            <Button type="button" size="sm" onClick={applyFilters}>
              Apply Filters
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Received Date
            </legend>
            {ADMISSION_DATE_RANGE_PRESETS.map((preset) => (
              <label key={preset} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="datePreset"
                  checked={draft.datePreset === preset}
                  onChange={() => setDraft((prev) => ({ ...prev, datePreset: preset }))}
                />
                {datePresetLabel(preset)}
              </label>
            ))}
            {draft.datePreset === "CUSTOM" ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs text-[var(--issm-muted)]">
                  From Date
                  <Input
                    type="date"
                    value={draft.from}
                    onChange={(event) => setDraft((prev) => ({ ...prev, from: event.target.value }))}
                    className="mt-1"
                  />
                </label>
                <label className="text-xs text-[var(--issm-muted)]">
                  To Date
                  <Input
                    type="date"
                    value={draft.to}
                    onChange={(event) => setDraft((prev) => ({ ...prev, to: event.target.value }))}
                    className="mt-1"
                  />
                </label>
              </div>
            ) : null}
          </fieldset>

          <CheckboxGroup
            title="Provider"
            options={PROVIDER_FILTER_OPTIONS.map((provider) => ({
              value: provider,
              label: providerLabel(provider),
            }))}
            selected={draft.providers}
            onToggle={(value) =>
              setDraft((prev) => ({ ...prev, providers: toggle(prev.providers, value) }))
            }
          />
          <CheckboxGroup
            title="Result"
            options={ADMISSION_INTAKE_RESULTS.map((result) => ({
              value: result,
              label: resultLabel(result),
            }))}
            selected={draft.results}
            onToggle={(value) =>
              setDraft((prev) => ({ ...prev, results: toggle(prev.results, value) }))
            }
          />
          <CheckboxGroup
            title="Integration"
            options={integrations.map((row) => ({
              value: row.id,
              label: row.displayName || providerLabel(row.provider),
            }))}
            selected={draft.integrationIds}
            onToggle={(value) =>
              setDraft((prev) => ({ ...prev, integrationIds: toggle(prev.integrationIds, value) }))
            }
            empty="No configured integrations."
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.needsReview}
              onChange={(event) => setDraft((prev) => ({ ...prev, needsReview: event.target.checked }))}
            />
            Needs review
          </label>
          {draftError ? (
            <p className="m-0 text-sm text-red-700" role="alert">
              {draftError}
            </p>
          ) : null}
        </div>
      </AdmissionsDrawer>

      <AdmissionsDrawer
        open={Boolean(details)}
        onClose={() => setDetails(null)}
        title="Intake receipt details"
        description={details ? formatDateTime(details.received_at, timeZone) : undefined}
      >
        {details ? (
          <ReceiptDetails
            event={details}
            integrationLabel={integrationName(details.integration_id)}
            timeZone={timeZone}
            retryAction={retryAction}
            retryPending={retryPending}
          />
        ) : null}
      </AdmissionsDrawer>
    </div>
  );
}

function CheckboxGroup({
  title,
  options,
  selected,
  onToggle,
  empty,
}: {
  title: string;
  options: Array<{ value: string; label: string }>;
  selected: string[];
  onToggle: (value: string) => void;
  empty?: string;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {title}
      </legend>
      {options.length === 0 ? (
        <p className="m-0 text-sm text-[var(--issm-muted)]">{empty ?? "None available."}</p>
      ) : (
        options.map((option) => (
          <label key={option.value} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={selected.includes(option.value)}
              onChange={() => onToggle(option.value)}
            />
            {option.label}
          </label>
        ))
      )}
    </fieldset>
  );
}

function IntakeRow({
  event,
  integrationLabel,
  timeZone = null,
  retryAction,
  retryPending,
  menuOpen,
  onToggleMenu,
  onView,
}: {
  event: AdmissionIntegrationIntakeEvent;
  integrationLabel: string | null;
  timeZone?: string | null;
  retryAction: (formData: FormData) => void;
  retryPending: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onView: () => void;
}) {
  const received = formatReceived(event.received_at, timeZone);
  const processed = formatReceived(event.processed_at, timeZone);
  const leadId = leadIdOf(event);
  const retryable = isRetryable(event);
  return (
    <tr className="border-b border-[var(--issm-line)]">
      <td className="px-2 py-3">
        {received ? (
          <div className="leading-tight">
            <div>{received.day}</div>
            <div className="text-xs text-[var(--issm-muted)]">{received.time}</div>
          </div>
        ) : (
          "—"
        )}
      </td>
      <td className="px-2 py-3">
        {processed ? (
          <div className="leading-tight">
            <div>{processed.day}</div>
            <div className="text-xs text-[var(--issm-muted)]">{processed.time}</div>
          </div>
        ) : (
          "—"
        )}
      </td>
      <td className="px-2 py-3">{providerLabel(event.provider, true)}</td>
      <td className="px-2 py-3">{integrationLabel ?? "—"}</td>
      <td className="px-2 py-3">
        <div className="flex flex-wrap items-center gap-1">
          <AdmissionsStatusBadge label={resultLabel(event.result)} tone={toneForResult(event.result)} />
          {event.needs_review && event.result !== "AMBIGUOUS_DUPLICATE" ? (
            <AdmissionsStatusBadge label="NEEDS REVIEW" tone="warning" />
          ) : null}
        </div>
      </td>
      <td className="px-2 py-3">
        {leadId ? (
          <Link className="font-mono text-xs text-[var(--issm-blue)] underline" href={`/admissions/leads/${leadId}`}>
            {shortId(leadId)}
          </Link>
        ) : (
          "—"
        )}
      </td>
      <td className="px-2 py-3">
        <div className="flex items-center gap-1">
          {retryable ? (
            <form data-issm-confirm="save" action={retryAction}>
              <input type="hidden" name="eventId" value={event.id} />
              <Button type="submit" size="sm" variant="outline" disabled={retryPending}>
                Retry
              </Button>
            </form>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={onView}>
              View
            </Button>
          )}
          <div className="relative">
            <Button type="button" size="sm" variant="ghost" aria-label="More actions" onClick={onToggleMenu}>
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </Button>
            {menuOpen ? (
              <div className="absolute right-0 z-10 mt-1 min-w-[9rem] rounded-lg border border-[var(--issm-line)] bg-white p-1 shadow">
                <button
                  type="button"
                  className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--issm-bg)]"
                  onClick={onView}
                >
                  View details
                </button>
              </div>
            ) : null}
          </div>
        </div>
        {retryable ? (
          <span className="mt-1 block text-[11px] text-[var(--issm-muted)]">
            {isAutoRetryQueued(event) ? "Auto-retry queued" : "Operator retry"}
          </span>
        ) : null}
      </td>
    </tr>
  );
}

function DetailLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 text-sm">
      <dt className="text-[var(--issm-muted)]">{label}</dt>
      <dd className="m-0 break-all text-[var(--issm-ink)]">{children}</dd>
    </div>
  );
}

function ReceiptDetails({
  event,
  integrationLabel,
  timeZone = null,
  retryAction,
  retryPending,
}: {
  event: AdmissionIntegrationIntakeEvent;
  integrationLabel: string | null;
  timeZone?: string | null;
  retryAction: (formData: FormData) => void;
  retryPending: boolean;
}) {
  const leadId = leadIdOf(event);
  const retryable = isRetryable(event);
  const configureHref = `/admissions/integrations/${providerKeyToSlug(event.provider)}`;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="m-0 font-mono text-xs text-[var(--issm-muted)]">{event.id}</p>
        <AdmissionsStatusBadge label={resultLabel(event.result)} tone={toneForResult(event.result)} />
      </div>
      {event.result === "AUTH_ERROR" ? (
        <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3 text-sm">
          <p className="m-0 font-semibold">{providerLabel(event.provider, true)}</p>
          <p className="m-0 mt-1">Authentication required</p>
          <p className="m-0 mt-1 text-[var(--issm-muted)]">
            {event.error_summary ?? "Page access token has not been configured."}
          </p>
          <Button asChild size="sm" className="mt-2" variant="outline">
            <Link href={configureHref}>Configure Integration</Link>
          </Button>
        </div>
      ) : null}
      <section>
        <h3 className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Overview
        </h3>
        <dl className="m-0 space-y-1.5">
          <DetailLine label="Receipt ID">{event.receipt_code ?? event.id}</DetailLine>
          <DetailLine label="Provider">{providerLabel(event.provider)}</DetailLine>
          <DetailLine label="Integration">{integrationLabel ?? "—"}</DetailLine>
          <DetailLine label="Result">{resultLabel(event.result)}</DetailLine>
          <DetailLine label="Lead ID">
            {leadId ? (
              <Link className="text-[var(--issm-blue)] underline" href={`/admissions/leads/${leadId}`}>
                {leadId}
              </Link>
            ) : (
              "—"
            )}
          </DetailLine>
        </dl>
      </section>
      <section>
        <h3 className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Source details
        </h3>
        <dl className="m-0 space-y-1.5">
          <DetailLine label="External Reference">{event.external_lead_id ?? "—"}</DetailLine>
          <DetailLine label="Form / Campaign">{event.form_or_campaign ?? "—"}</DetailLine>
          <DetailLine label="Source">{event.source ?? "—"}</DetailLine>
        </dl>
      </section>
      <section>
        <h3 className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Processing
        </h3>
        <dl className="m-0 space-y-1.5">
          <DetailLine label="Received">{formatDateTime(event.received_at, timeZone)}</DetailLine>
          <DetailLine label="Processed">{formatDateTime(event.processed_at, timeZone)}</DetailLine>
          <DetailLine label="Attempts">{event.attempt_number ?? 0}</DetailLine>
          <DetailLine label="Last Attempt">{formatDateTime(event.last_attempt_at, timeZone)}</DetailLine>
          <DetailLine label="Reason">{event.error_summary ?? "—"}</DetailLine>
          <DetailLine label="Retry eligibility">
            {retryable ? (isAutoRetryQueued(event) ? "Auto-retry queued" : "Operator retry") : "Not retryable"}
          </DetailLine>
          <DetailLine label="Assignment">
            {event.assignment_mode
              ? `${event.assignment_mode}${event.assigned_to_user_id ? ` → ${shortId(event.assigned_to_user_id)}` : ""}`
              : "—"}
          </DetailLine>
        </dl>
        {retryable ? (
          <form data-issm-confirm="save" action={retryAction} className="mt-3">
            <input type="hidden" name="eventId" value={event.id} />
            <Button type="submit" size="sm" disabled={retryPending}>
              Retry
            </Button>
          </form>
        ) : null}
      </section>
      <section>
        <h3 className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Attribution
        </h3>
        <dl className="m-0 space-y-1.5">
          <DetailLine label="Source">{event.source ?? "—"}</DetailLine>
          <DetailLine label="Campaign">{event.form_or_campaign ?? "—"}</DetailLine>
          <DetailLine label="Vendor">{event.vendor_id ? shortId(event.vendor_id) : "—"}</DetailLine>
        </dl>
      </section>
      <section>
        <h3 className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          Technical details
        </h3>
        <dl className="m-0 space-y-1.5">
          <DetailLine label="Integration ID">{event.integration_id ?? "—"}</DetailLine>
          <DetailLine label="Idempotency key">{event.idempotency_key}</DetailLine>
          <DetailLine label="External reference">{event.external_lead_id ?? "—"}</DetailLine>
          {event.trace_id ? <DetailLine label="Trace">{event.trace_id}</DetailLine> : null}
        </dl>
      </section>
    </div>
  );
}
