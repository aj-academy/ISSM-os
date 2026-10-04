"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallsMultiSelect } from "@/components/admissions/calls-multi-select";
import {
  AdmissionsBackButton,
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  ADMISSION_DATE_RANGE_PRESET_LABELS,
  ADMISSION_DATE_RANGE_PRESETS,
  type AdmissionDateRangePreset,
} from "@/lib/admissions/date-range-presets";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  ADMISSION_LEAD_CALL_OUTCOMES,
  admissionLeadDisplayName,
  type AdmissionCallsListResult,
  type AdmissionLeadCall,
  type AdmissionLeadCallOutcome,
} from "@/types/admissions";

const BASE = "/admissions/calls";

type StaffOption = { id: string; full_name: string; email: string };

type CallsFilters = {
  scope: "MY" | "TEAM";
  counsellorIds: string[];
  outcomes: string[];
  datePreset: AdmissionDateRangePreset;
  dateFrom: string;
  dateTo: string;
  search: string;
  page: number;
  pageSize: number;
};

function formatDuration(seconds: number | null | undefined) {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const whole = Math.round(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  if (m <= 0) return `${s}s`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function formatPercent(rate: number | null) {
  if (rate == null || !Number.isFinite(rate)) return null;
  return `${(rate * 100).toFixed(1)}%`;
}

function followUpLabel(value: string | null | undefined) {
  if (!value) return { text: "—", tone: "muted" as const };
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return { text: "—", tone: "muted" as const };
  const now = new Date();
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const startTomorrow = new Date(startToday);
  startTomorrow.setDate(startTomorrow.getDate() + 1);
  const startDayAfter = new Date(startTomorrow);
  startDayAfter.setDate(startDayAfter.getDate() + 1);
  if (due < startToday) return { text: `Overdue · ${formatAdmissionDateTime(value)}`, tone: "danger" as const };
  if (due < startTomorrow) return { text: `Today · ${formatAdmissionDateTime(value)}`, tone: "warning" as const };
  if (due < startDayAfter) return { text: `Tomorrow · ${formatAdmissionDateTime(value)}`, tone: "info" as const };
  return { text: formatAdmissionDateTime(value), tone: "muted" as const };
}

function outcomeTone(outcome: string) {
  if (outcome === "CONNECTED") return "success" as const;
  if (outcome === "CALLBACK_REQUESTED") return "info" as const;
  if (outcome === "NO_ANSWER" || outcome === "BUSY") return "warning" as const;
  return "neutral" as const;
}

function leadName(call: AdmissionLeadCall) {
  if (call.lead_first_name || call.lead_last_name) {
    return admissionLeadDisplayName({
      first_name: call.lead_first_name ?? "",
      middle_name: call.lead_middle_name ?? null,
      last_name: call.lead_last_name ?? "",
    });
  }
  return call.lead_number ?? "Lead";
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

export function AdmissionsCallsWorkspace({
  result,
  filters,
  staffOptions,
  canManageLeadOps,
  configured,
  loadError,
  roleLabel,
}: {
  result: AdmissionCallsListResult | null;
  filters: CallsFilters;
  staffOptions: StaffOption[];
  canManageLeadOps: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draftSearch, setDraftSearch] = useState(filters.search);
  const [draftCounsellors, setDraftCounsellors] = useState(filters.counsellorIds);
  const [draftOutcomes, setDraftOutcomes] = useState(filters.outcomes);
  const [draftPreset, setDraftPreset] = useState(filters.datePreset);
  const [draftFrom, setDraftFrom] = useState(filters.dateFrom);
  const [draftTo, setDraftTo] = useState(filters.dateTo);

  const calls = result?.rows ?? [];
  const summary = result?.summary;
  const total = result?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  function hrefFor(next: Partial<CallsFilters>) {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    if (merged.scope !== "MY") params.set("scope", merged.scope);
    if (merged.counsellorIds.length > 0) params.set("counsellorIds", merged.counsellorIds.join(","));
    if (merged.outcomes.length > 0) params.set("outcomes", merged.outcomes.join(","));
    if (merged.datePreset !== "LAST_30_DAYS") params.set("datePreset", merged.datePreset);
    if (merged.datePreset === "CUSTOM" && merged.dateFrom) params.set("dateFrom", merged.dateFrom);
    if (merged.datePreset === "CUSTOM" && merged.dateTo) params.set("dateTo", merged.dateTo);
    if (merged.search) params.set("search", merged.search);
    if (merged.page > 1) params.set("page", String(merged.page));
    if (merged.pageSize !== 25) params.set("pageSize", String(merged.pageSize));
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  function navigate(next: Partial<CallsFilters>) {
    startTransition(() => {
      router.push(hrefFor(next));
    });
  }

  function applyFilters(event?: FormEvent) {
    event?.preventDefault();
    navigate({
      counsellorIds: draftCounsellors,
      outcomes: draftOutcomes,
      datePreset: draftPreset,
      dateFrom: draftFrom,
      dateTo: draftTo,
      search: draftSearch.trim(),
      page: 1,
    });
  }

  const staffById = useMemo(
    () => new Map(staffOptions.map((staff) => [staff.id, staff.full_name])),
    [staffOptions],
  );

  const chips = useMemo(() => {
    const items: Array<{ key: string; label: string; clear: Partial<CallsFilters> }> = [];
    if (filters.datePreset !== "ALL") {
      items.push({
        key: "date",
        label:
          filters.datePreset === "CUSTOM"
            ? `${filters.dateFrom || "…"} → ${filters.dateTo || "…"}`
            : ADMISSION_DATE_RANGE_PRESET_LABELS[filters.datePreset],
        clear: { datePreset: "ALL", dateFrom: "", dateTo: "", page: 1 },
      });
    }
    for (const id of filters.counsellorIds) {
      items.push({
        key: `c-${id}`,
        label: `Counsellor: ${staffById.get(id) ?? id.slice(0, 8)}`,
        clear: {
          counsellorIds: filters.counsellorIds.filter((value) => value !== id),
          page: 1,
        },
      });
    }
    for (const outcome of filters.outcomes) {
      items.push({
        key: `o-${outcome}`,
        label: `Outcome: ${ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome as AdmissionLeadCallOutcome] ?? outcome}`,
        clear: {
          outcomes: filters.outcomes.filter((value) => value !== outcome),
          page: 1,
        },
      });
    }
    if (filters.search) {
      items.push({
        key: "search",
        label: `Search: ${filters.search}`,
        clear: { search: "", page: 1 },
      });
    }
    return items;
  }, [filters, staffById]);

  const maxOutcome = Math.max(
    1,
    ...ADMISSION_LEAD_CALL_OUTCOMES.map((outcome) => summary?.outcomeBreakdown[outcome] ?? 0),
  );
  const maxCounsellorCalls = Math.max(
    1,
    ...(summary?.counsellorStats.map((row) => row.calls) ?? [1]),
  );
  const maxDaily = Math.max(1, ...(summary?.dailyTrend.map((row) => row.calls) ?? [1]));

  if (!configured) {
    return (
      <AdmissionsEmptyState
        title="Database is not configured"
        description="Connect Supabase before reviewing call activity."
      />
    );
  }

  if (loadError) {
    return <AdmissionsEmptyState title="Unable to load calls" description={loadError} />;
  }

  const hasFilters = chips.length > 0 || filters.scope === "TEAM";

  return (
    <div className={`space-y-4 ${pending ? "opacity-80" : ""}`}>
      <AdmissionsPageHeader
        title="Calls / Activities"
        description="Track counsellor calls, outcomes and next actions."
        leading={<AdmissionsBackButton fallbackHref="/admissions/dashboard" />}
        actions={
          <Button asChild size="sm">
            <Link href="/admissions/leads">Lead Command Desk</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Call scope">
        <Button
          type="button"
          size="sm"
          variant={filters.scope === "MY" ? "default" : "outline"}
          onClick={() => navigate({ scope: "MY", counsellorIds: [], page: 1 })}
        >
          My Calls
        </Button>
        {canManageLeadOps ? (
          <Button
            type="button"
            size="sm"
            variant={filters.scope === "TEAM" ? "default" : "outline"}
            onClick={() => navigate({ scope: "TEAM", page: 1 })}
          >
            Team Calls
          </Button>
        ) : null}
        <span className="self-center text-[11px] text-[var(--issm-muted)]">{roleLabel}</span>
      </div>

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {[
            { label: "Total Calls", value: String(summary.totalCalls), hint: null },
            {
              label: "Connected",
              value: String(summary.connected),
              hint: formatPercent(summary.connectedRate),
            },
            {
              label: "Callback Required",
              value: String(summary.callbackRequired),
              hint: null,
            },
            {
              label: "Unique Leads",
              value: String(summary.uniqueLeads),
              hint: null,
            },
            {
              label: "Avg Duration",
              value:
                summary.averageDurationSeconds != null
                  ? formatDuration(summary.averageDurationSeconds)
                  : null,
              hint: null,
            },
          ]
            .filter((card) => card.value != null)
            .map((card) => (
              <div
                key={card.label}
                className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3"
              >
                <p className="m-0 text-[10px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  {card.label}
                </p>
                <p className="m-0 mt-1 text-2xl font-semibold tabular-nums text-[var(--issm-ink)]">
                  {card.value}
                </p>
                {card.hint ? (
                  <p className="m-0 mt-0.5 text-xs font-medium text-[var(--issm-muted)]">{card.hint}</p>
                ) : null}
              </div>
            ))}
        </div>
      ) : null}

      <form
        className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3"
        onSubmit={applyFilters}
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[10rem] space-y-1">
            <label htmlFor="datePreset" className="block text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Date Range
            </label>
            <select
              id="datePreset"
              value={draftPreset}
              onChange={(event) => setDraftPreset(event.target.value as AdmissionDateRangePreset)}
              className={admissionsControlClassName}
            >
              {ADMISSION_DATE_RANGE_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {ADMISSION_DATE_RANGE_PRESET_LABELS[preset]}
                </option>
              ))}
            </select>
          </div>
          {draftPreset === "CUSTOM" ? (
            <>
              <div className="space-y-1">
                <label htmlFor="dateFrom" className="block text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                  From
                </label>
                <input
                  id="dateFrom"
                  type="date"
                  value={draftFrom}
                  onChange={(event) => setDraftFrom(event.target.value)}
                  className={admissionsControlClassName}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="dateTo" className="block text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                  To
                </label>
                <input
                  id="dateTo"
                  type="date"
                  value={draftTo}
                  onChange={(event) => setDraftTo(event.target.value)}
                  className={admissionsControlClassName}
                />
              </div>
            </>
          ) : null}
          {canManageLeadOps && filters.scope === "TEAM" ? (
            <CallsMultiSelect
              id="counsellorIds"
              label="Counsellor"
              options={staffOptions.map((staff) => ({
                value: staff.id,
                label: staff.full_name,
              }))}
              values={draftCounsellors}
              onChange={setDraftCounsellors}
              placeholder="All counsellors"
            />
          ) : null}
          <CallsMultiSelect
            id="outcomes"
            label="Outcome"
            options={ADMISSION_LEAD_CALL_OUTCOMES.map((outcome) => ({
              value: outcome,
              label: ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome],
            }))}
            values={draftOutcomes}
            onChange={setDraftOutcomes}
            placeholder="All outcomes"
          />
          <div className="min-w-[12rem] flex-1 space-y-1">
            <label htmlFor="calls-search" className="block text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Search
            </label>
            <input
              id="calls-search"
              value={draftSearch}
              onChange={(event) => setDraftSearch(event.target.value)}
              placeholder="Lead name, mobile, lead ID…"
              className={admissionsControlClassName}
            />
          </div>
          <Button type="submit" size="sm">
            Apply
          </Button>
        </div>
        {chips.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {chips.map((chip) => (
              <Link
                key={chip.key}
                href={hrefFor({ ...chip.clear, page: 1 })}
                className="inline-flex items-center rounded-full border border-[var(--issm-line)] bg-[var(--issm-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--issm-ink)] no-underline"
              >
                {chip.label} ×
              </Link>
            ))}
            <Link
              href={hrefFor({
                counsellorIds: [],
                outcomes: [],
                datePreset: "LAST_30_DAYS",
                dateFrom: "",
                dateTo: "",
                search: "",
                page: 1,
              })}
              className="text-[11px] font-semibold text-[var(--issm-brand-dark)] no-underline"
            >
              Clear All
            </Link>
          </div>
        ) : null}
      </form>

      <div className="grid gap-4 xl:grid-cols-3">
        <AdmissionsSectionCard title="Outcome Distribution" description="Within current filters">
          <ul className="m-0 list-none space-y-2 p-0">
            {ADMISSION_LEAD_CALL_OUTCOMES.map((outcome) => {
              const count = summary?.outcomeBreakdown[outcome] ?? 0;
              const width = `${Math.round((count / maxOutcome) * 100)}%`;
              return (
                <li key={outcome}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span>{ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome]}</span>
                    <span className="tabular-nums font-semibold">{count}</span>
                  </div>
                  <div className="h-2 rounded bg-[var(--issm-bg)]">
                    <div
                      className="h-2 rounded bg-[var(--issm-brand)]/80"
                      style={{ width }}
                      aria-hidden
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </AdmissionsSectionCard>

        <AdmissionsSectionCard title="Counsellor Activity" description="Objective call volumes">
          {(summary?.counsellorStats.length ?? 0) === 0 ? (
            <p className="m-0 text-sm text-[var(--issm-muted)]">No counsellor activity in range.</p>
          ) : (
            <ul className="m-0 list-none space-y-3 p-0">
              {summary!.counsellorStats.slice(0, 8).map((row) => (
                <li key={row.staffUserId}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold">{row.staffName}</span>
                    <span className="shrink-0 tabular-nums text-[var(--issm-muted)]">
                      {row.calls} · {row.connected} conn · {row.callbackRequested} cb · {row.uniqueLeads} leads
                    </span>
                  </div>
                  <div className="h-2 rounded bg-[var(--issm-bg)]">
                    <div
                      className="h-2 rounded bg-[var(--issm-navy)]/70"
                      style={{ width: `${Math.round((row.calls / maxCounsellorCalls) * 100)}%` }}
                      aria-hidden
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </AdmissionsSectionCard>

        <AdmissionsSectionCard title="Call Activity Trend" description="Calls by day">
          {(summary?.dailyTrend.length ?? 0) === 0 ? (
            <p className="m-0 text-sm text-[var(--issm-muted)]">No daily activity in range.</p>
          ) : (
            <div className="flex h-40 items-end gap-1">
              {summary!.dailyTrend.slice(-21).map((point) => (
                <div key={point.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <div
                    className="w-full rounded-t bg-[var(--issm-brand)]/70"
                    style={{ height: `${Math.max(4, Math.round((point.calls / maxDaily) * 100))}%` }}
                    title={`${point.date}: ${point.calls}`}
                    aria-label={`${point.date}: ${point.calls} calls`}
                  />
                  <span className="truncate text-[9px] text-[var(--issm-muted)]">
                    {point.date.slice(5)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </AdmissionsSectionCard>
      </div>

      <AdmissionsSectionCard
        title="Call log"
        description={`${total} call${total === 1 ? "" : "s"} · page ${filters.page} of ${totalPages}`}
      >
        {calls.length === 0 ? (
          <AdmissionsEmptyState
            title={hasFilters ? "No calls found" : "No calls have been logged yet"}
            description={
              hasFilters
                ? "No call activity matches the selected filters."
                : "Calls recorded from Lead Desk will appear here."
            }
            action={
              hasFilters ? (
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={hrefFor({
                      counsellorIds: [],
                      outcomes: [],
                      datePreset: "LAST_30_DAYS",
                      dateFrom: "",
                      dateTo: "",
                      search: "",
                      page: 1,
                    })}
                  >
                    Clear Filters
                  </Link>
                </Button>
              ) : (
                <Button asChild size="sm" variant="outline">
                  <Link href="/admissions/leads">Open Lead Command Desk</Link>
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="hidden md:block">
              <AdmissionsDataTable stickyHeader>
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Counsellor</th>
                    <th>Called At</th>
                    <th>Outcome</th>
                    <th className="hidden lg:table-cell">Duration</th>
                    <th className="hidden xl:table-cell">Notes</th>
                    <th className="hidden lg:table-cell">Next Follow-up</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {calls.map((call) => {
                    const name = leadName(call);
                    const fu = followUpLabel(call.next_follow_up_at);
                    return (
                      <tr key={call.id}>
                        <td>
                          <Link
                            href={`/admissions/leads?desk=${call.lead_id}`}
                            className="font-semibold text-[var(--issm-ink)] no-underline hover:underline"
                          >
                            {name}
                          </Link>
                          <div className="font-mono text-[10px] text-[var(--issm-muted)]">
                            {call.lead_number ?? "—"}
                            {call.lead_mobile ? ` · ${call.lead_mobile}` : ""}
                          </div>
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--issm-navy)] text-[10px] font-bold text-white">
                              {initials(call.staff_name ?? "?")}
                            </span>
                            <span className="text-xs">{call.staff_name ?? "—"}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-xs">
                          {formatAdmissionDateTime(call.called_at)}
                        </td>
                        <td>
                          <AdmissionsStatusBadge
                            label={
                              ADMISSION_LEAD_CALL_OUTCOME_LABELS[
                                call.outcome as AdmissionLeadCallOutcome
                              ]
                            }
                            tone={outcomeTone(call.outcome)}
                          />
                        </td>
                        <td className="hidden text-xs lg:table-cell">
                          {formatDuration(call.duration_seconds)}
                        </td>
                        <td
                          className="hidden max-w-[14rem] truncate text-xs xl:table-cell"
                          title={call.remarks ?? undefined}
                        >
                          {call.remarks ?? "—"}
                        </td>
                        <td
                          className={`hidden text-xs lg:table-cell ${
                            fu.tone === "danger"
                              ? "font-semibold text-red-700"
                              : fu.tone === "warning"
                                ? "font-semibold text-amber-700"
                                : ""
                          }`}
                        >
                          {fu.text}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/admissions/leads?desk=${call.lead_id}`}>Open Lead</Link>
                            </Button>
                            <Button asChild size="sm" variant="ghost">
                              <Link href={`/admissions/leads/${call.lead_id}#lead-calls`}>
                                Log Again
                              </Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </AdmissionsDataTable>
            </div>

            <div className="space-y-3 md:hidden">
              {calls.map((call) => {
                const name = leadName(call);
                const fu = followUpLabel(call.next_follow_up_at);
                return (
                  <article
                    key={call.id}
                    className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="m-0 font-semibold text-[var(--issm-ink)]">{name}</p>
                        <p className="m-0 font-mono text-[10px] text-[var(--issm-muted)]">
                          {call.lead_number ?? "—"}
                          {call.lead_mobile ? ` · ${call.lead_mobile}` : ""}
                        </p>
                      </div>
                      <AdmissionsStatusBadge
                        label={
                          ADMISSION_LEAD_CALL_OUTCOME_LABELS[
                            call.outcome as AdmissionLeadCallOutcome
                          ]
                        }
                        tone={outcomeTone(call.outcome)}
                      />
                    </div>
                    <p className="mt-2 m-0 flex items-center gap-1.5 text-xs text-[var(--issm-muted)]">
                      <Phone className="h-3.5 w-3.5" aria-hidden />
                      {call.staff_name ?? "—"} · {formatAdmissionDateTime(call.called_at)}
                    </p>
                    <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                          Duration
                        </dt>
                        <dd className="m-0">{formatDuration(call.duration_seconds)}</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                          Next Follow-up
                        </dt>
                        <dd className="m-0 text-xs">{fu.text}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                          Notes
                        </dt>
                        <dd className="m-0 text-xs">{call.remarks ?? "—"}</dd>
                      </div>
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button asChild size="sm" className="min-h-11">
                        <Link href={`/admissions/leads?desk=${call.lead_id}`}>Open Lead</Link>
                      </Button>
                      <Button asChild size="sm" variant="outline" className="min-h-11">
                        <Link href={`/admissions/leads/${call.lead_id}#lead-calls`}>Log Again</Link>
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>

            {totalPages > 1 ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <p className="m-0 text-xs text-[var(--issm-muted)]">
                  Showing {(filters.page - 1) * filters.pageSize + 1}–
                  {Math.min(filters.page * filters.pageSize, total)} of {total}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={filters.page <= 1}
                    onClick={() => navigate({ page: Math.max(1, filters.page - 1) })}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={filters.page >= totalPages}
                    onClick={() => navigate({ page: Math.min(totalPages, filters.page + 1) })}
                  >
                    Next
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
