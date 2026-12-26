"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Download, RotateCcw, Search } from "lucide-react";
import { DataTablePagination } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  admissionLeadSourceLabel,
  type AdmissionLeadAssignmentEvent,
  type AssignmentHistoryFilterOptions,
} from "@/types/admissions";
import { cn } from "@/lib/utils";

export type ReassignmentHistoryFilterState = {
  search: string;
  reassignmentStatus: string;
  previousAssigneeId: string;
  newAssigneeId: string;
  reassignedById: string;
  historyDateFrom: string;
  historyDateTo: string;
  historySource: string;
  historyProgrammeId: string;
};

type LeadReassignmentHistoryPanelProps = {
  rows: AdmissionLeadAssignmentEvent[];
  total: number;
  page: number;
  pageSize: number;
  filters: ReassignmentHistoryFilterState;
  filterOptions: AssignmentHistoryFilterOptions;
  canManageLeadOps: boolean;
  timeZone?: string | null;
};

const BASE_HISTORY = "/admissions/leads";

function buildHistoryHref(
  current: ReassignmentHistoryFilterState,
  overrides: Partial<ReassignmentHistoryFilterState> & { page?: number; pageSize?: number },
  currentPageSize: number,
) {
  const merged = { ...current, ...overrides };
  const params = new URLSearchParams();
  params.set("queue", "HISTORY");
  if (merged.search) params.set("search", merged.search);
  if (merged.reassignmentStatus && merged.reassignmentStatus !== "ALL") {
    params.set("reassignmentStatus", merged.reassignmentStatus);
  }
  if (merged.previousAssigneeId) params.set("previousAssigneeId", merged.previousAssigneeId);
  if (merged.newAssigneeId) params.set("newAssigneeId", merged.newAssigneeId);
  if (merged.reassignedById) params.set("reassignedById", merged.reassignedById);
  if (merged.historyDateFrom) params.set("historyDateFrom", merged.historyDateFrom);
  if (merged.historyDateTo) params.set("historyDateTo", merged.historyDateTo);
  if (merged.historySource && merged.historySource !== "ALL") {
    params.set("historySource", merged.historySource);
  }
  if (merged.historyProgrammeId) params.set("historyProgrammeId", merged.historyProgrammeId);
  const nextPageSize = overrides.pageSize ?? currentPageSize;
  if (nextPageSize && nextPageSize !== 25) {
    params.set("pageSize", String(nextPageSize));
  }
  if (overrides.page && overrides.page > 1) {
    params.set("page", String(overrides.page));
  }
  return `${BASE_HISTORY}?${params.toString()}`;
}

function buildExportHref(filters: ReassignmentHistoryFilterState) {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.reassignmentStatus && filters.reassignmentStatus !== "ALL") {
    params.set("reassignmentStatus", filters.reassignmentStatus);
  }
  if (filters.previousAssigneeId) params.set("previousAssigneeId", filters.previousAssigneeId);
  if (filters.newAssigneeId) params.set("newAssigneeId", filters.newAssigneeId);
  if (filters.reassignedById) params.set("reassignedById", filters.reassignedById);
  if (filters.historyDateFrom) params.set("historyDateFrom", filters.historyDateFrom);
  if (filters.historyDateTo) params.set("historyDateTo", filters.historyDateTo);
  if (filters.historySource && filters.historySource !== "ALL") {
    params.set("historySource", filters.historySource);
  }
  if (filters.historyProgrammeId) params.set("historyProgrammeId", filters.historyProgrammeId);
  const qs = params.toString();
  return qs
    ? `/admissions/leads/assignment-history/export?${qs}`
    : "/admissions/leads/assignment-history/export";
}

function formatSourceLabel(
  code: string | null | undefined,
  sourceOptions: AssignmentHistoryFilterOptions["sources"],
) {
  if (!code) return "—";
  const matched = sourceOptions.find((item) => item.code.toUpperCase() === code.toUpperCase());
  if (matched?.name) return matched.name;
  return admissionLeadSourceLabel(code);
}

export function LeadReassignmentHistoryPanel({
  rows,
  total,
  page,
  pageSize,
  filters,
  filterOptions,
  canManageLeadOps,
  timeZone = null,
}: LeadReassignmentHistoryPanelProps) {
  const router = useRouter();
  const [searchDraft, setSearchDraft] = useState(filters.search);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const hasActiveFilters = Boolean(
    filters.search ||
      (filters.reassignmentStatus && filters.reassignmentStatus !== "ALL") ||
      filters.previousAssigneeId ||
      filters.newAssigneeId ||
      filters.reassignedById ||
      filters.historyDateFrom ||
      filters.historyDateTo ||
      (filters.historySource && filters.historySource !== "ALL") ||
      filters.historyProgrammeId,
  );

  function applyChange(patch: Partial<ReassignmentHistoryFilterState>) {
    router.push(buildHistoryHref(filters, { ...patch, page: 1 }, pageSize));
  }

  return (
    <AdmissionsSectionCard
      title="Reassignment History"
      description={
        canManageLeadOps
          ? "Complete assignment and reassignment audit trail across authorized leads. Older leads assigned before audit tracking was enabled do not have historical records."
          : "Assignment and reassignment history for leads currently assigned to you."
      }
      actions={
        canManageLeadOps ? (
          <Button asChild size="sm" variant="outline">
            <a href={buildExportHref(filters)} download>
              <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Export CSV
            </a>
          </Button>
        ) : null
      }
    >
      <div
        className="mb-4 space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3"
        data-testid="reassignment-history-filters"
      >
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            applyChange({ search: searchDraft.trim() });
          }}
        >
          <div className="relative min-w-[14rem] flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--issm-muted)]"
              aria-hidden
            />
            <Input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search lead name, lead ID, reason or remarks…"
              aria-label="Search reassignment history"
              className="h-9 bg-white pl-8 text-xs"
            />
          </div>
          <Button type="submit" size="sm">
            Search
          </Button>
          {hasActiveFilters ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setSearchDraft("");
                router.push(`${BASE_HISTORY}?queue=HISTORY`);
              }}
            >
              <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden />
              Reset filters
            </Button>
          ) : null}
        </form>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-[11px]">
            <span className="block font-semibold text-[var(--issm-muted)]">
              Reassignment status
            </span>
            <select
              aria-label="Reassignment status"
              value={filters.reassignmentStatus || "ALL"}
              onChange={(event) => applyChange({ reassignmentStatus: event.target.value })}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 text-xs text-[var(--issm-ink)]"
            >
              <option value="ALL">All assignment events</option>
              <option value="REASSIGNED">Reassigned only</option>
              <option value="INITIAL_ASSIGNED">Initial assignment only</option>
              <option value="UNASSIGNED">Unassigned / cleared</option>
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="block font-semibold text-[var(--issm-muted)]">
              Previous assignee
            </span>
            <select
              aria-label="Previous assignee"
              value={filters.previousAssigneeId}
              onChange={(event) => applyChange({ previousAssigneeId: event.target.value })}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 text-xs text-[var(--issm-ink)]"
            >
              <option value="">All previous assignees</option>
              {filterOptions.previousAssignees.map((staff) => (
                <option key={staff.id} value={staff.id}>
                  {staff.full_name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="block font-semibold text-[var(--issm-muted)]">
              New / Current assignee
            </span>
            <select
              aria-label="New or current assignee"
              value={filters.newAssigneeId}
              onChange={(event) => applyChange({ newAssigneeId: event.target.value })}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 text-xs text-[var(--issm-ink)]"
            >
              <option value="">All new / current assignees</option>
              {filterOptions.newAssignees.map((staff) => (
                <option key={staff.id} value={staff.id}>
                  {staff.full_name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="block font-semibold text-[var(--issm-muted)]">Reassigned by</span>
            <select
              aria-label="Reassigned by"
              value={filters.reassignedById}
              onChange={(event) => applyChange({ reassignedById: event.target.value })}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 text-xs text-[var(--issm-ink)]"
            >
              <option value="">All actors</option>
              {filterOptions.reassignedBy.map((staff) => (
                <option key={staff.id} value={staff.id}>
                  {staff.full_name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="block font-semibold text-[var(--issm-muted)]">From date</span>
            <input
              type="date"
              aria-label="Reassignment date from"
              value={filters.historyDateFrom}
              onChange={(event) => applyChange({ historyDateFrom: event.target.value })}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 text-xs text-[var(--issm-ink)]"
            />
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="block font-semibold text-[var(--issm-muted)]">To date</span>
            <input
              type="date"
              aria-label="Reassignment date to"
              value={filters.historyDateTo}
              onChange={(event) => applyChange({ historyDateTo: event.target.value })}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 text-xs text-[var(--issm-ink)]"
            />
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="block font-semibold text-[var(--issm-muted)]">Source</span>
            <select
              aria-label="Lead source"
              value={filters.historySource || "ALL"}
              onChange={(event) => applyChange({ historySource: event.target.value })}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 text-xs text-[var(--issm-ink)]"
            >
              <option value="ALL">All sources</option>
              {filterOptions.sources.map((src) => (
                <option key={src.code} value={src.code}>
                  {src.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px]">
            <span className="block font-semibold text-[var(--issm-muted)]">Programme</span>
            <select
              aria-label="Lead programme"
              value={filters.historyProgrammeId}
              onChange={(event) => applyChange({ historyProgrammeId: event.target.value })}
              className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2 text-xs text-[var(--issm-ink)]"
            >
              <option value="">All programmes</option>
              {filterOptions.programmes.map((prog) => (
                <option key={prog.id} value={prog.id}>
                  {prog.code} · {prog.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {rows.length === 0 ? (
        <AdmissionsEmptyState
          title="No reassignment history found"
          description={
            hasActiveFilters
              ? "No assignment or reassignment events match the selected filters."
              : "Lead assignments and reassignments will appear here as they occur."
          }
        />
      ) : (
        <>
          <div className="hidden overflow-x-auto min-[1025px]:block">
            <AdmissionsDataTable stickyHeader>
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Lead</th>
                  <th>Status</th>
                  <th>Previous Assignee</th>
                  <th>New Assignee</th>
                  <th>Reassigned By</th>
                  <th>Source &amp; Programme</th>
                  <th>Reason &amp; Remarks</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const isReassignment =
                    item.event_type === "LEAD_REASSIGNED" || Boolean(item.previous_owner_user_id);
                  const isUnassigned = !item.new_owner_user_id;
                  const statusLabel = isReassignment
                    ? "Reassigned"
                    : isUnassigned
                      ? "Unassigned"
                      : "Initial Assignment";
                  const sourceLabel = formatSourceLabel(item.lead_source, filterOptions.sources);
                  const programmeLabel = item.lead_programme_code
                    ? `${item.lead_programme_code}${item.lead_programme_name ? ` · ${item.lead_programme_name}` : ""}`
                    : item.lead_programme_name ?? "—";

                  return (
                    <tr key={item.id} data-testid="reassignment-history-row">
                      <td className="whitespace-nowrap text-[11px] text-[var(--issm-muted)]">
                        {formatAdmissionDateTime(item.performed_at, timeZone)}
                      </td>
                      <td>
                        <Link
                          href={`/admissions/leads/${item.lead_id}`}
                          className="block max-w-[12rem] truncate font-semibold text-[var(--issm-navy)] no-underline hover:underline"
                        >
                          {item.lead_name ?? item.lead_id.slice(0, 8)}
                        </Link>
                        <span className="block font-mono text-[10px] text-[var(--issm-muted)]">
                          {item.lead_number ?? item.lead_id.slice(0, 8)}
                        </span>
                      </td>
                      <td>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            isReassignment
                              ? "bg-amber-100 text-amber-800"
                              : isUnassigned
                                ? "bg-slate-100 text-slate-700"
                                : "bg-blue-100 text-blue-800",
                          )}
                        >
                          {isReassignment ? (
                            <ArrowRightLeft className="h-3 w-3" aria-hidden />
                          ) : null}
                          {statusLabel}
                        </span>
                      </td>
                      <td className="text-[11px]">
                        {item.previous_owner_name ??
                          (item.previous_owner_user_id ? "Previous counsellor" : "—")}
                      </td>
                      <td className="text-[11px] font-medium text-[var(--issm-ink)]">
                        {item.new_owner_name ??
                          (item.new_owner_user_id ? "Assigned counsellor" : "Unassigned")}
                      </td>
                      <td className="text-[11px] text-[var(--issm-muted)]">
                        {item.performed_by_name ?? (item.performed_by ? "Staff" : "System")}
                      </td>
                      <td className="max-w-[11rem] text-[11px]">
                        <span className="block truncate font-medium text-[var(--issm-ink)]">
                          {sourceLabel}
                        </span>
                        <span className="block truncate text-[10px] text-[var(--issm-muted)]">
                          {programmeLabel}
                        </span>
                      </td>
                      <td className="max-w-[15rem] text-[11px]">
                        <span
                          className="block truncate text-[var(--issm-ink)]"
                          title={item.reason ?? ""}
                        >
                          {item.reason ?? "—"}
                        </span>
                        {item.admin_remarks ? (
                          <span
                            className="block truncate text-[10px] text-[var(--issm-muted)]"
                            title={item.admin_remarks}
                          >
                            {item.admin_remarks}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </AdmissionsDataTable>
          </div>

          <div className="space-y-3 min-[1025px]:hidden">
            {rows.map((item) => {
              const isReassignment =
                item.event_type === "LEAD_REASSIGNED" || Boolean(item.previous_owner_user_id);
              const isUnassigned = !item.new_owner_user_id;
              const statusLabel = isReassignment
                ? "Reassigned"
                : isUnassigned
                  ? "Unassigned"
                  : "Initial Assignment";
              return (
                <article
                  key={item.id}
                  className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        href={`/admissions/leads/${item.lead_id}`}
                        className="font-semibold text-[var(--issm-navy)] no-underline hover:underline"
                      >
                        {item.lead_name ?? item.lead_id.slice(0, 8)}
                      </Link>
                      <p className="m-0 font-mono text-[10px] text-[var(--issm-muted)]">
                        {item.lead_number ?? item.lead_id.slice(0, 8)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        isReassignment
                          ? "bg-amber-100 text-amber-800"
                          : isUnassigned
                            ? "bg-slate-100 text-slate-700"
                            : "bg-blue-100 text-blue-800",
                      )}
                    >
                      {statusLabel}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1 text-[11px] text-[var(--issm-muted)]">
                    <p className="m-0">
                      <strong className="text-[var(--issm-ink)]">Previous:</strong>{" "}
                      {item.previous_owner_name ??
                        (item.previous_owner_user_id ? "Previous counsellor" : "—")}
                    </p>
                    <p className="m-0">
                      <strong className="text-[var(--issm-ink)]">New:</strong>{" "}
                      {item.new_owner_name ??
                        (item.new_owner_user_id ? "Assigned counsellor" : "Unassigned")}
                    </p>
                    <p className="m-0">
                      <strong className="text-[var(--issm-ink)]">By:</strong>{" "}
                      {item.performed_by_name ?? (item.performed_by ? "Staff" : "System")} ·{" "}
                      {formatAdmissionDateTime(item.performed_at, timeZone)}
                    </p>
                    <p className="m-0">
                      <strong className="text-[var(--issm-ink)]">Source / Programme:</strong>{" "}
                      {formatSourceLabel(item.lead_source, filterOptions.sources)}
                      {item.lead_programme_code ? ` · ${item.lead_programme_code}` : ""}
                    </p>
                    {item.reason ? (
                      <p className="m-0 text-[var(--issm-ink)]">Reason: {item.reason}</p>
                    ) : null}
                    {item.admin_remarks ? (
                      <p className="m-0">Remarks: {item.admin_remarks}</p>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <div className="mt-4 border-t border-[var(--issm-line)] pt-3">
        <DataTablePagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          getPageHref={(nextPage) => buildHistoryHref(filters, { page: nextPage }, pageSize)}
          getPageSizeHref={(nextSize) => buildHistoryHref(filters, { page: 1, pageSize: nextSize }, pageSize)}
          alwaysShow
        />
      </div>
    </AdmissionsSectionCard>
  );
}
