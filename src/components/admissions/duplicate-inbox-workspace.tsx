"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import {
  LeadDeskDateRangeBar,
  type LeadDeskDateRangeValue,
} from "@/components/admissions/lead-desk-date-range-bar";
import {
  AdmissionsBackButton,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import type { DuplicateInboxListItem } from "@/server/services/admissions/lead-duplicate-inbox";
import { resolveDuplicateSubmissionAction } from "@/server/actions/admissions-leads";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import type { AdmissionDateRangePreset } from "@/lib/admissions/date-range-presets";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { admissionLeadSourceLabel } from "@/types/admissions";
import { cn } from "@/lib/utils";

type DuplicateQueueCounts = {
  TOTAL: number;
  NEW_TODAY: number;
  VENDOR: number;
  IMPORT: number;
  INTEGRATION: number;
  NEEDS_REVIEW: number;
};

type DuplicateFilters = {
  search: string;
  status: string;
  duplicateType: string;
  from: string;
  to: string;
  preset: string;
};

const BASE = "/admissions/duplicates";
const PAGE_SIZES = [10, 20, 25, 50, 100] as const;

type DuplicateQueueKey =
  | "TOTAL"
  | "NEW_TODAY"
  | "VENDOR"
  | "IMPORT"
  | "INTEGRATION"
  | "NEEDS_REVIEW";

const badgeFilledPink =
  "border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)]";
const badgeActivePink =
  "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)] ring-2 ring-[var(--issm-brand)]/25 ring-offset-1";

const QUEUE_BADGES: Array<{
  key: DuplicateQueueKey;
  label: string;
  hint: string;
}> = [
  { key: "TOTAL", label: "Total", hint: "All duplicate submissions" },
  { key: "NEW_TODAY", label: "New Today", hint: "Received today" },
  { key: "VENDOR", label: "Vendor", hint: "Vendor channel matches" },
  { key: "IMPORT", label: "Import", hint: "Import batch matches" },
  { key: "INTEGRATION", label: "Integration", hint: "Integration matches" },
  { key: "NEEDS_REVIEW", label: "Needs Review", hint: "Awaiting counsellor review" },
];

const STATUS_QUEUE_OPTIONS = [
  { key: "ALL", label: "All statuses" },
  { key: "AUTO_MATCHED", label: "Auto matched" },
  { key: "NEEDS_REVIEW", label: "Needs review" },
  { key: "RESOLVED", label: "Resolved" },
  { key: "NOT_DUPLICATE", label: "Not duplicate" },
];

function formatWhen(value: string) {
  return formatAdmissionDateTime(value);
}

function todayCivil() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function resolveActiveQueue(filters: {
  status: string;
  duplicateType: string;
  from: string;
  to: string;
  preset: string;
}): DuplicateQueueKey {
  if (filters.duplicateType === "VENDOR") return "VENDOR";
  if (filters.duplicateType === "IMPORT") return "IMPORT";
  if (filters.duplicateType === "INTEGRATION") return "INTEGRATION";
  if (filters.status === "NEEDS_REVIEW") return "NEEDS_REVIEW";
  if (filters.preset === "TODAY" || (filters.from && filters.from === filters.to && filters.from === todayCivil())) {
    return "NEW_TODAY";
  }
  return "TOTAL";
}

export function DuplicateInboxWorkspace({
  rows,
  total,
  page,
  pageSize,
  filters,
  queueCounts,
  queueCountsUnavailable = false,
  bootstrapQueueCounts = false,
  canResolveDuplicates = false,
  loadError,
  configured,
}: {
  rows: DuplicateInboxListItem[];
  total: number;
  page: number;
  pageSize: number;
  filters: DuplicateFilters;
  queueCounts: DuplicateQueueCounts;
  queueCountsUnavailable?: boolean;
  /** When true, mount fetches KPI badges via JSON (SSR skipped the COUNT fan-out). */
  bootstrapQueueCounts?: boolean;
  /** Ops managers / Admissions Admin / GSA can mark reviewed. */
  canResolveDuplicates?: boolean;
  loadError?: string;
  configured: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [listPending, setListPending] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [liveRows, setLiveRows] = useState(rows);
  const [liveTotal, setLiveTotal] = useState(total);
  const [livePage, setLivePage] = useState(page);
  const [livePageSize, setLivePageSize] = useState(pageSize);
  const [liveFilters, setLiveFilters] = useState(filters);
  const [liveQueueCounts, setLiveQueueCounts] = useState(queueCounts);
  const [liveQueueUnavailable, setLiveQueueUnavailable] = useState(queueCountsUnavailable);
  const listAbortRef = useRef<AbortController | null>(null);
  const activeQueue = resolveActiveQueue(liveFilters);
  const busy = isPending || listPending;

  const propsSyncKey = `${page}|${pageSize}|${total}|${rows.length}|${rows[0]?.id ?? ""}|${rows[rows.length - 1]?.id ?? ""}|${JSON.stringify(filters)}`;
  const [syncedPropsKey, setSyncedPropsKey] = useState(propsSyncKey);
  if (propsSyncKey !== syncedPropsKey) {
    setSyncedPropsKey(propsSyncKey);
    setLiveRows(rows);
    setLiveTotal(total);
    setLivePage(page);
    setLivePageSize(pageSize);
    setLiveFilters(filters);
  }

  useEffect(() => {
    if (!bootstrapQueueCounts || !configured || loadError) return;
    const abort = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/admissions/duplicates/queue-counts", {
          method: "GET",
          headers: { Accept: "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          signal: abort.signal,
        });
        const payload = (await response.json()) as {
          ok: boolean;
          counts: DuplicateQueueCounts | null;
        };
        if (!abort.signal.aborted && payload.ok && payload.counts) {
          setLiveQueueCounts(payload.counts);
          setLiveQueueUnavailable(false);
        }
      } catch {
        if (!abort.signal.aborted) setLiveQueueUnavailable(true);
      }
    })();
    return () => abort.abort();
  }, [bootstrapQueueCounts, configured, loadError]);

  function hrefFor(
    next: Partial<DuplicateFilters> & { page?: number; pageSize?: number },
    baseFilters: DuplicateFilters = liveFilters,
    basePageSize: number = livePageSize,
  ) {
    const params = new URLSearchParams();
    const merged = { ...baseFilters, ...next };
    if (merged.search) params.set("search", merged.search);
    if (merged.status && merged.status !== "ALL") params.set("status", merged.status);
    if (merged.duplicateType && merged.duplicateType !== "ALL") {
      params.set("duplicateType", merged.duplicateType);
    }
    if (merged.preset && merged.preset !== "CUSTOM" && merged.preset !== "ALL") {
      params.set("preset", merged.preset);
    }
    if (merged.from) params.set("from", merged.from);
    if (merged.to) params.set("to", merged.to);
    const nextPageSize = next.pageSize ?? basePageSize;
    if (nextPageSize && nextPageSize !== 25) params.set("pageSize", String(nextPageSize));
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  function syncUrl(href: string) {
    if (typeof window === "undefined") return;
    window.history.replaceState(window.history.state, "", href);
  }

  async function loadInboxPage(
    nextFilters: DuplicateFilters,
    nextPage: number,
    nextPageSize: number,
  ) {
    listAbortRef.current?.abort();
    const abort = new AbortController();
    listAbortRef.current = abort;
    setListPending(true);
    try {
      const response = await fetch("/api/admissions/duplicates/inbox-page", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        signal: abort.signal,
        body: JSON.stringify({
          ...nextFilters,
          page: nextPage,
          pageSize: nextPageSize,
        }),
      });
      const payload = (await response.json()) as {
        ok: boolean;
        rows: DuplicateInboxListItem[];
        total: number;
        page: number;
        pageSize: number;
        message?: string;
      };
      if (abort.signal.aborted) return;
      if (!payload.ok) {
        setActionMessage(payload.message ?? "Could not refresh duplicates.");
        return;
      }
      setLiveRows(payload.rows);
      setLiveTotal(payload.total);
      setLivePage(payload.page);
      setLivePageSize(payload.pageSize);
      setLiveFilters(nextFilters);
      syncUrl(
        hrefFor(
          { page: payload.page, pageSize: payload.pageSize },
          nextFilters,
          payload.pageSize,
        ),
      );
    } catch {
      if (!abort.signal.aborted) {
        setActionMessage("Could not refresh duplicates.");
      }
    } finally {
      if (!abort.signal.aborted) setListPending(false);
    }
  }

  function navigate(next: Partial<DuplicateFilters> & { page?: number; pageSize?: number }) {
    const nextFilters: DuplicateFilters = {
      ...liveFilters,
      search: next.search ?? liveFilters.search,
      status: next.status ?? liveFilters.status,
      duplicateType: next.duplicateType ?? liveFilters.duplicateType,
      from: next.from ?? liveFilters.from,
      to: next.to ?? liveFilters.to,
      preset: next.preset ?? liveFilters.preset,
    };
    const nextPage = next.page ?? 1;
    const nextPageSize = next.pageSize ?? livePageSize;
    void loadInboxPage(nextFilters, nextPage, nextPageSize);
  }

  function handleMarkReviewed(id: string, identityMismatch?: boolean) {
    setPendingId(id);
    setActionMessage(null);
    startTransition(async () => {
      const res = await resolveDuplicateSubmissionAction({
        id,
        status: "RESOLVED",
        note: identityMismatch
          ? "Reviewed duplicate enquiry (identity difference noted; canonical primary lead preserved)."
          : "Reviewed duplicate enquiry.",
      });
      setPendingId(null);
      setActionMessage(res.message);
      if (res.ok) {
        void loadInboxPage(liveFilters, livePage, livePageSize);
      }
    });
  }

  function applyQueueBadge(key: DuplicateQueueKey) {
    if (key === "TOTAL") {
      navigate({
        status: "ALL",
        duplicateType: "ALL",
        preset: "ALL",
        from: "",
        to: "",
        page: 1,
      });
      return;
    }
    if (key === "NEW_TODAY") {
      const day = todayCivil();
      navigate({
        status: "ALL",
        duplicateType: "ALL",
        preset: "TODAY",
        from: day,
        to: day,
        page: 1,
      });
      return;
    }
    if (key === "NEEDS_REVIEW") {
      navigate({
        status: "NEEDS_REVIEW",
        duplicateType: "ALL",
        page: 1,
      });
      return;
    }
    navigate({
      status: "ALL",
      duplicateType: key,
      page: 1,
    });
  }

  function onDateRangeGo(next: LeadDeskDateRangeValue) {
    navigate({
      status: next.queue || "ALL",
      preset: next.preset,
      from: next.from,
      to: next.to,
      page: 1,
    });
  }

  const columns = useMemo<IssmDataTableColumn<DuplicateInboxListItem>[]>(
    () => [
      {
        key: "incoming",
        label: "Incoming",
        getValue: (row) =>
          [row.incoming_first_name, row.incoming_last_name, row.incoming_mobile, row.incoming_email]
            .filter(Boolean)
            .join(" "),
      },
      {
        key: "source",
        label: "Source / Vendor",
        getValue: (row) =>
          `${row.source_code ? admissionLeadSourceLabel(row.source_code) : ""} ${row.vendor_label ?? row.duplicate_type}`,
      },
      {
        key: "received",
        label: "Received",
        getValue: (row) => row.received_at ?? "",
      },
      {
        key: "matched",
        label: "Matched Lead",
        getValue: (row) =>
          `${row.existing_lead_name ?? ""} ${row.existing_lead_number ?? ""} ${row.existing_status ?? ""}`,
      },
      {
        key: "reason",
        label: "Match reason",
        getValue: (row) => row.match_reason ?? "",
        className: "hidden lg:table-cell",
      },
      {
        key: "status",
        label: "Status",
        getValue: (row) => row.status,
      },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
      },
    ],
    [],
  );

  const dateBarValue: LeadDeskDateRangeValue = {
    preset: (liveFilters.preset as AdmissionDateRangePreset) || "LAST_30_DAYS",
    from: liveFilters.from,
    to: liveFilters.to,
    queue: liveFilters.status || "ALL",
  };

  return (
    <div className="max-w-full min-w-0 space-y-4 overflow-x-hidden">
      <AdmissionsPageHeader
        className="relative mb-3 border-b-0 pb-0 [&>div:last-child]:ml-auto"
        actions={
          <AdmissionsBackButton
            label="Back"
            fallbackHref="/admissions/leads"
            compactOnMobile={false}
            className="border-0 bg-transparent text-[var(--issm-ink)] shadow-none hover:bg-transparent [&_svg]:text-[#c93656]"
          />
        }
      />

      {!configured ? (
        <AdmissionsErrorState
          title="Not configured"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : loadError ? (
        <AdmissionsErrorState title="Could not load duplicates" description={loadError} />
      ) : (
        <>
          <LeadDeskDateRangeBar
            value={dateBarValue}
            queueOptions={STATUS_QUEUE_OPTIONS}
            busy={busy}
            onGo={onDateRangeGo}
            filtersSlot={
              <div className="flex h-10 min-w-[9.5rem] items-stretch overflow-hidden rounded-[2px] border border-[var(--issm-line)] bg-white">
                <span
                  className="inline-flex shrink-0 items-center border-r border-[var(--issm-line)] bg-[#f3f4f6] px-2.5 text-[11px] font-semibold text-[var(--issm-muted)]"
                >
                  Type
                </span>
                <select
                  aria-label="All types"
                  className={cn(
                    admissionsControlClassName,
                    "h-10 min-w-[7.5rem] rounded-none border-0 shadow-none focus-visible:ring-0",
                  )}
                  value={liveFilters.duplicateType || "ALL"}
                  onChange={(event) =>
                    navigate({ duplicateType: event.target.value, page: 1 })
                  }
                >
                  <option value="ALL">All types</option>
                  <option value="IMPORT">Import</option>
                  <option value="INTEGRATION">Integration</option>
                  <option value="VENDOR">Vendor</option>
                  <option value="WITHIN_FILE">Within file</option>
                  <option value="OTHER">Staff / other</option>
                </select>
              </div>
            }
          />

          <AdmissionsSectionCard
            title="Duplicate Inbox"
            className={cn("transition-opacity duration-150", busy && "opacity-60")}
          >
            <div
              className="mb-3 flex justify-start"
              data-testid="duplicate-inbox-queue-badges"
            >
              <div
                className="flex flex-wrap items-center justify-start gap-1.5"
                aria-label="Duplicate queue totals"
              >
                {QUEUE_BADGES.map((card) => {
                  const active = activeQueue === card.key;
                  const count = liveQueueCounts[card.key] ?? 0;
                  return (
                    <button
                      key={card.key}
                      type="button"
                      title={card.hint}
                      onClick={() => applyQueueBadge(card.key)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-[2px] border px-2 py-1 text-[11px] font-semibold",
                        active ? badgeActivePink : badgeFilledPink,
                      )}
                    >
                      <span>{card.label}</span>
                      <span className="tabular-nums">
                        {liveQueueUnavailable ? "—" : count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {actionMessage ? (
              <div className="mb-3 rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs text-[var(--issm-ink)]">
                {actionMessage}
              </div>
            ) : null}

            {liveRows.length === 0 && !liveFilters.search.trim() && !listPending ? (
              <AdmissionsEmptyState
                title="No duplicate submissions"
                description={
                  canResolveDuplicates
                    ? "When a vendor, import, or staff re-entry matches an existing lead, it appears here for review."
                    : "Duplicates you attempt to add appear here. Admissions Admin can see every institution duplicate."
                }
              />
            ) : (
              <IssmDataTable
                tableId="admissions-duplicate-inbox"
                mode="server"
                columnSort={false}
                preserveDataOnLoading
                rows={liveRows}
                columns={columns}
                getRowKey={(row) => row.id}
                defaultPageSize={25}
                pageSizeOptions={PAGE_SIZES}
                serverTotal={liveTotal}
                serverPage={livePage}
                serverPageSize={livePageSize}
                serverSearch={liveFilters.search}
                loading={listPending}
                hasActiveSearch={Boolean(liveFilters.search.trim())}
                searchPlaceholder="Search name, mobile, email…"
                emptyMessage="No duplicate submissions."
                noMatchMessage="No duplicates matched your search."
                onServerQueryChange={(query) => {
                  navigate({
                    search: query.search,
                    page: query.page,
                    pageSize: query.pageSize,
                  });
                }}
                renderRow={(row) => (
                  <>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px] font-semibold text-[var(--issm-ink)]">
                          {[row.incoming_first_name, row.incoming_last_name]
                            .filter(Boolean)
                            .join(" ") || "—"}
                        </span>
                        {row.identity_mismatch ? (
                          <span className="rounded-[2px] bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                            {row.match_reason === "AMBIGUOUS_MOBILE_EMAIL_CONFLICT" ||
                            row.match_reason === "DUPLICATE_EMAIL"
                              ? "Identity Review: Email Match / Mobile Differs"
                              : "Identity Review: Name Differs"}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-[var(--issm-muted)]">
                        {row.incoming_mobile_masked ?? row.incoming_mobile ?? "—"}
                      </div>
                      <div className="text-[11px] text-[var(--issm-muted)]">
                        {row.incoming_email_masked ?? row.incoming_email ?? "—"}
                      </div>
                      {row.external_submission_id || row.receipt_code ? (
                        <div className="mt-0.5 font-mono text-[10px] text-[var(--issm-muted)]">
                          {[row.receipt_code, row.external_submission_id]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div className="text-[12px]">
                        {row.source_code ? admissionLeadSourceLabel(row.source_code) : "—"}
                      </div>
                      <div className="text-[11px] text-[var(--issm-muted)]">
                        {row.vendor_label === "Staff manual" || row.duplicate_type === "OTHER"
                          ? row.vendor_label ?? "Staff / other"
                          : (row.vendor_label ?? row.duplicate_type)}
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-[11px]">
                      {formatWhen(row.received_at)}
                    </td>
                    <td>
                      {row.existing_lead_id ? (
                        <>
                          <div className="text-[12px] font-semibold">
                            {row.existing_lead_name ?? "Lead"}
                          </div>
                          <div className="font-mono text-[10px] text-[var(--issm-muted)]">
                            {row.existing_lead_number}
                          </div>
                          {row.existing_mobile_masked || row.existing_email_masked ? (
                            <div className="text-[11px] text-[var(--issm-muted)]">
                              {[row.existing_mobile_masked, row.existing_email_masked]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          ) : null}
                          <div className="text-[11px] text-[var(--issm-muted)]">
                            {row.existing_primary_source ?? "—"} ·{" "}
                            {row.existing_owner_name ?? "Unassigned"} ·{" "}
                            {row.existing_status ?? "—"}
                          </div>
                        </>
                      ) : (
                        <span className="text-[11px] text-[var(--issm-amber)]">Needs review</span>
                      )}
                    </td>
                    <td className="hidden max-w-[12rem] text-[11px] lg:table-cell">
                      {row.match_reason ?? "—"}
                    </td>
                    <td>
                      <span className="rounded-[2px] bg-[var(--issm-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--issm-ink)]">
                        {row.status.replaceAll("_", " ")}
                      </span>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.existing_lead_id ? (
                          <Button
                            asChild
                            size="sm"
                            className="h-8 rounded-[2px] bg-[var(--issm-brand)] px-3 text-[11px] font-semibold text-white hover:bg-[var(--issm-brand-dark)]"
                          >
                            <Link href={`/admissions/leads/${row.existing_lead_id}`}>
                              Open Existing Lead
                            </Link>
                          </Button>
                        ) : null}
                        {canResolveDuplicates &&
                        row.status !== "RESOLVED" &&
                        row.status !== "NOT_DUPLICATE" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 rounded-[2px] border-[var(--issm-navy)] px-3 text-[11px] font-semibold text-[var(--issm-navy)] hover:border-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)] hover:text-[var(--issm-brand-dark)]"
                            disabled={busy && pendingId === row.id}
                            onClick={() => handleMarkReviewed(row.id, row.identity_mismatch)}
                          >
                            {busy && pendingId === row.id ? "Saving…" : "Mark Reviewed"}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </>
                )}
              />
            )}
          </AdmissionsSectionCard>
        </>
      )}
    </div>
  );
}
