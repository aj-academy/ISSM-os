"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import {
  AdmissionsEmptyState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsModal,
  AdmissionsProcessDeskChrome,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { AdmissionsDatePicker } from "@/components/admissions/ui/date-picker";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";
import {
  FEE_DISCUSSION_QUEUE_STATUS_LABELS,
  FEE_DISCUSSION_QUEUE_STATUSES,
  FEE_DISCUSSION_UNIVERSITY_UNSET,
  type FeeDiscussionQueueStatus,
} from "@/lib/admissions/fee-discussion-queue";
import type { AdmissionFeeDiscussionListItem } from "@/types/admissions";

type StaffOption = { id: string; full_name: string; email: string };
type ProgrammeOption = { id: string; code: string; name: string };
type IntakeOption = { id: string; code: string; name: string };
type UniversityOption = { id: string; code: string; name: string };

type FeeDiscussionFilters = {
  status: FeeDiscussionQueueStatus;
  search: string;
  awardingUniversityId: string;
  programmeId: string;
  counsellorId: string;
  intakeId: string;
  scheduledFrom: string;
  scheduledTo: string;
  completedFrom: string;
  completedTo: string;
  page: number;
  pageSize: number;
};

type AdvancedDraft = {
  status: FeeDiscussionQueueStatus;
  programmeId: string;
  counsellorId: string;
  intakeId: string;
  scheduledFrom: string;
  scheduledTo: string;
  completedFrom: string;
  completedTo: string;
};

const BASE = "/admissions/fees";

function formatDateTime(value: string | null) {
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

function toneForQueueStatus(
  status: FeeDiscussionQueueStatus,
): "success" | "danger" | "info" | "warning" | "neutral" {
  if (status === "COMPLETED") return "success";
  if (status === "CANCELLED") return "danger";
  if (status === "SCHEDULED") return "info";
  return "warning";
}

function draftFromFilters(filters: FeeDiscussionFilters): AdvancedDraft {
  return {
    status: filters.status,
    programmeId: filters.programmeId,
    counsellorId: filters.counsellorId,
    intakeId: filters.intakeId,
    scheduledFrom: filters.scheduledFrom,
    scheduledTo: filters.scheduledTo,
    completedFrom: filters.completedFrom,
    completedTo: filters.completedTo,
  };
}

function countAdvancedFilters(filters: FeeDiscussionFilters) {
  let count = 0;
  if (filters.programmeId) count += 1;
  if (filters.counsellorId) count += 1;
  if (filters.intakeId) count += 1;
  if (filters.scheduledFrom || filters.scheduledTo) count += 1;
  if (filters.completedFrom || filters.completedTo) count += 1;
  return count;
}

export function AdmissionsFeeDiscussionWorkspace({
  items,
  total,
  counts,
  filters,
  universities,
  programmes,
  intakes,
  staffOptions,
  canFilterByCounsellor,
  configured,
  loadError,
  roleLabel: _roleLabel,
}: {
  items: AdmissionFeeDiscussionListItem[];
  total: number;
  counts: Record<FeeDiscussionQueueStatus, number>;
  filters: FeeDiscussionFilters;
  universities: UniversityOption[];
  programmes: ProgrammeOption[];
  intakes: IntakeOption[];
  staffOptions: StaffOption[];
  canFilterByCounsellor: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<AdvancedDraft>(() => draftFromFilters(filters));

  function hrefFor(next: Partial<FeeDiscussionFilters>) {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    params.set("status", merged.status);
    if (merged.search) params.set("search", merged.search);
    if (merged.awardingUniversityId) {
      params.set("awardingUniversityId", merged.awardingUniversityId);
    }
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.counsellorId) params.set("counsellorId", merged.counsellorId);
    if (merged.intakeId) params.set("intakeId", merged.intakeId);
    if (merged.scheduledFrom) params.set("scheduledFrom", merged.scheduledFrom);
    if (merged.scheduledTo) params.set("scheduledTo", merged.scheduledTo);
    if (merged.completedFrom) params.set("completedFrom", merged.completedFrom);
    if (merged.completedTo) params.set("completedTo", merged.completedTo);
    if (merged.page > 1) params.set("page", String(merged.page));
    if (merged.pageSize !== 20) params.set("pageSize", String(merged.pageSize));
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  function openFilters() {
    setDraft(draftFromFilters(filters));
    setFiltersOpen(true);
  }

  function closeFilters() {
    setFiltersOpen(false);
    setDraft(draftFromFilters(filters));
  }

  function applyFilters() {
    setFiltersOpen(false);
    router.push(
      hrefFor({
        ...draft,
        page: 1,
      }),
    );
  }

  function resetFilters() {
    setDraft({
      status: filters.status,
      programmeId: "",
      counsellorId: "",
      intakeId: "",
      scheduledFrom: "",
      scheduledTo: "",
      completedFrom: "",
      completedTo: "",
    });
  }

  const activeFilterCount = countAdvancedFilters(filters);
  const hasAdvancedFilters = activeFilterCount > 0;

  const columns = useMemo<IssmDataTableColumn<AdmissionFeeDiscussionListItem>[]>(
    () => [
      { key: "student", label: "Student", getValue: (row) => row.student_name },
      { key: "application", label: "Application", getValue: (row) => row.application_number },
      {
        key: "programme",
        label: "Programme",
        getValue: (row) =>
          row.programme_code ? `${row.programme_code} — ${row.programme_name}` : "",
        className: "hidden md:table-cell",
      },
      {
        key: "university",
        label: "University",
        getValue: (row) => row.awarding_university_name ?? "",
        className: "hidden lg:table-cell",
      },
      {
        key: "counsellor",
        label: "Counsellor",
        getValue: (row) => row.assigned_counsellor_name ?? "",
        className: "hidden md:table-cell",
      },
      { key: "scheduled", label: "Scheduled", getValue: (row) => row.scheduled_at ?? "" },
      { key: "status", label: "Status", getValue: (row) => row.queue_status },
      {
        key: "next",
        label: "Next Action",
        getValue: (row) => row.next_action ?? "",
        className: "hidden xl:table-cell",
      },
      { key: "actions", label: "Open", sortable: false, getValue: () => "" },
    ],
    [],
  );

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<FeeDiscussionFilters> }> = [];
    if (filters.programmeId) {
      const programme = programmes.find((row) => row.id === filters.programmeId);
      chips.push({
        key: "programmeId",
        label: `Programme: ${programme?.code ?? "Selected"}`,
        clear: { programmeId: "", page: 1 },
      });
    }
    if (filters.counsellorId) {
      const staff = staffOptions.find((row) => row.id === filters.counsellorId);
      chips.push({
        key: "counsellorId",
        label: `Counsellor: ${staff?.full_name ?? "Selected"}`,
        clear: { counsellorId: "", page: 1 },
      });
    }
    if (filters.intakeId) {
      const intake = intakes.find((row) => row.id === filters.intakeId);
      chips.push({
        key: "intakeId",
        label: `Intake: ${intake?.code ?? "Selected"}`,
        clear: { intakeId: "", page: 1 },
      });
    }
    if (filters.scheduledFrom || filters.scheduledTo) {
      chips.push({
        key: "scheduled",
        label: `Scheduled: ${filters.scheduledFrom || "…"} → ${filters.scheduledTo || "…"}`,
        clear: { scheduledFrom: "", scheduledTo: "", page: 1 },
      });
    }
    if (filters.completedFrom || filters.completedTo) {
      chips.push({
        key: "completed",
        label: `Completed: ${filters.completedFrom || "…"} → ${filters.completedTo || "…"}`,
        clear: { completedFrom: "", completedTo: "", page: 1 },
      });
    }
    return chips;
  }, [filters, programmes, staffOptions, intakes]);

  const emptyCopy =
    hasAdvancedFilters || filters.search || filters.awardingUniversityId
      ? {
          title: "No fee discussion records match these filters.",
          description: "Try adjusting university, search, or advanced filters.",
        }
      : {
          title: `No ${FEE_DISCUSSION_QUEUE_STATUS_LABELS[filters.status].toLowerCase()} students`,
          description: "Students appear here when they reach Round 4 fee discussion.",
        };

  return (
    <div className="max-w-full min-w-0 space-y-4 overflow-x-hidden">
      <AdmissionsProcessDeskChrome fallbackHref="/admissions/dashboard" />

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect Supabase before using the fee discussion workspace."
        />
      ) : null}
      {loadError ? (
        <AdmissionsEmptyState title="Unable to load fee discussions" description={loadError} />
      ) : null}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {FEE_DISCUSSION_QUEUE_STATUSES.map((status) => (
          <Link
            key={status}
            href={hrefFor({ status, page: 1 })}
            className={
              filters.status === status
                ? "rounded-lg border border-[var(--issm-brand)]/40 border-l-4 border-l-[var(--issm-brand)] bg-[var(--issm-brand-soft)] px-3 py-2 no-underline"
                : "rounded-lg border border-[var(--issm-line)] border-l-4 border-l-[var(--issm-navy)] bg-white px-3 py-2 no-underline"
            }
          >
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              {FEE_DISCUSSION_QUEUE_STATUS_LABELS[status]}
            </p>
            <p className="m-0 mt-1 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
              {counts[status]}
            </p>
          </Link>
        ))}
      </div>

      <AdmissionsFilterBar className="items-end">
        <AdmissionsField id="awardingUniversityId" label="University" className="min-w-0 w-full basis-full sm:min-w-[180px] sm:w-auto sm:flex-1">
          <select
            id="awardingUniversityId"
            className={admissionsControlClassName}
            value={filters.awardingUniversityId}
            onChange={(event) => {
              router.push(
                hrefFor({ awardingUniversityId: event.target.value, page: 1 }),
              );
            }}
          >
            <option value="">All Universities</option>
            <option value={FEE_DISCUSSION_UNIVERSITY_UNSET}>University Not Set</option>
            {universities.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </AdmissionsField>
        <div className="pb-0.5">
          <Button
            type="button"
            size="sm"
            variant={hasAdvancedFilters || filtersOpen ? "default" : "outline"}
            onClick={openFilters}
          >
            <Filter className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {hasAdvancedFilters ? `Filters (${activeFilterCount})` : "Filters"}
          </Button>
        </div>
      </AdmissionsFilterBar>

      {activeFilterChips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {activeFilterChips.map((chip) => (
            <Link
              key={chip.key}
              href={hrefFor(chip.clear)}
              className="inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[var(--issm-line)] bg-white px-2.5 text-[11px] font-semibold text-[var(--issm-ink)] no-underline"
            >
              {chip.label}
              <span aria-hidden>×</span>
            </Link>
          ))}
          <Button asChild size="sm" variant="ghost">
            <Link
              href={hrefFor({
                programmeId: "",
                counsellorId: "",
                intakeId: "",
                scheduledFrom: "",
                scheduledTo: "",
                completedFrom: "",
                completedTo: "",
                page: 1,
              })}
            >
              Clear All
            </Link>
          </Button>
        </div>
      ) : null}

      {!loadError && configured ? (
        items.length === 0 &&
        !filters.search.trim() &&
        !filters.awardingUniversityId &&
        !hasAdvancedFilters ? (
          <AdmissionsEmptyState title={emptyCopy.title} description={emptyCopy.description} />
        ) : (
          <IssmDataTable
            tableId="admissions-fee-discussion"
            mode="server"
            columnSort={false}
            preserveDataOnLoading
            rows={items}
            columns={columns}
            getRowKey={(row) => row.application_id}
            defaultPageSize={20}
            pageSizeOptions={ISSM_DATA_TABLE_PAGE_SIZES}
            serverTotal={total}
            serverPage={filters.page}
            serverPageSize={filters.pageSize}
            serverSearch={filters.search}
            hasActiveSearch={
              Boolean(filters.search.trim()) ||
              Boolean(filters.awardingUniversityId) ||
              hasAdvancedFilters
            }
            searchPlaceholder="Student, application, email…"
            emptyMessage={emptyCopy.title}
            noMatchMessage={emptyCopy.description}
            tableClassName="[&_table]:min-w-[720px]"
            onServerQueryChange={(query) => {
              router.push(
                hrefFor({
                  search: query.search,
                  page: query.page,
                  pageSize: query.pageSize,
                }),
              );
            }}
            renderRow={(row) => (
              <>
                <td className="text-[12px] font-semibold text-[var(--issm-ink)]">{row.student_name}</td>
                <td className="font-mono text-[11px] text-[var(--issm-muted)]">
                  {row.application_number}
                </td>
                <td className="hidden text-[11px] md:table-cell">
                  {row.programme_code ? `${row.programme_code} — ${row.programme_name}` : "—"}
                </td>
                <td className="hidden text-[11px] lg:table-cell">
                  {row.awarding_university_name ?? (
                    <span className="text-[var(--issm-amber)]">Not set</span>
                  )}
                </td>
                <td className="hidden text-[11px] md:table-cell">
                  {row.assigned_counsellor_name ?? "—"}
                </td>
                <td className="whitespace-nowrap text-[11px] text-[var(--issm-muted)]">
                  {formatDateTime(row.scheduled_at)}
                </td>
                <td>
                  <AdmissionsStatusBadge
                    label={FEE_DISCUSSION_QUEUE_STATUS_LABELS[row.queue_status]}
                    tone={toneForQueueStatus(row.queue_status)}
                  />
                </td>
                <td className="hidden text-[11px] text-[var(--issm-muted)] xl:table-cell">
                  {row.next_action}
                </td>
                <td>
                  <Button
                    asChild
                    size="sm"
                    className="h-8 rounded-[2px] bg-[var(--issm-brand)] px-3 text-[11px] font-semibold text-white hover:bg-[var(--issm-brand-dark)]"
                  >
                    <Link href={`/admissions/applications/${row.application_id}?tab=fees`}>
                      Open
                    </Link>
                  </Button>
                </td>
              </>
            )}
          />
        )
      ) : null}

      <AdmissionsModal
        open={filtersOpen}
        onClose={closeFilters}
        title="Fee discussion filters"
        description="Selections apply only after you click Apply Filters."
        size="md"
        className="sm:max-w-[560px]"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button type="button" size="sm" variant="outline" onClick={resetFilters}>
              Reset
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={closeFilters}>
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={applyFilters}>
                Apply Filters
              </Button>
            </div>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <AdmissionsField id="filterStatus" label="Fee Status">
            <select
              id="filterStatus"
              className={admissionsControlClassName}
              value={draft.status}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  status: event.target.value as FeeDiscussionQueueStatus,
                }))
              }
            >
              {FEE_DISCUSSION_QUEUE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {FEE_DISCUSSION_QUEUE_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </AdmissionsField>
          <AdmissionsField id="filterProgramme" label="Programme">
            <select
              id="filterProgramme"
              className={admissionsControlClassName}
              value={draft.programmeId}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, programmeId: event.target.value }))
              }
            >
              <option value="">All programmes</option>
              {programmes.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.code} — {row.name}
                </option>
              ))}
            </select>
          </AdmissionsField>
          {canFilterByCounsellor ? (
            <AdmissionsField id="filterCounsellor" label="Counsellor">
              <select
                id="filterCounsellor"
                className={admissionsControlClassName}
                value={draft.counsellorId}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, counsellorId: event.target.value }))
                }
              >
                <option value="">All counsellors</option>
                {staffOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.full_name}
                  </option>
                ))}
              </select>
            </AdmissionsField>
          ) : null}
          <AdmissionsField id="filterIntake" label="Intake">
            <select
              id="filterIntake"
              className={admissionsControlClassName}
              value={draft.intakeId}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, intakeId: event.target.value }))
              }
            >
              <option value="">All intakes</option>
              {intakes.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.code} — {row.name}
                </option>
              ))}
            </select>
          </AdmissionsField>
          <AdmissionsField id="scheduledFrom" label="Scheduled from">
            <div className="h-10 overflow-visible rounded-[2px] border border-[var(--issm-line)] bg-white">
              <AdmissionsDatePicker
                value={draft.scheduledFrom}
                onChange={(next) => setDraft((prev) => ({ ...prev, scheduledFrom: next }))}
                placeholder="From date"
                aria-label="Scheduled from"
              />
            </div>
          </AdmissionsField>
          <AdmissionsField id="scheduledTo" label="Scheduled to">
            <div className="h-10 overflow-visible rounded-[2px] border border-[var(--issm-line)] bg-white">
              <AdmissionsDatePicker
                value={draft.scheduledTo}
                onChange={(next) => setDraft((prev) => ({ ...prev, scheduledTo: next }))}
                placeholder="To date"
                aria-label="Scheduled to"
              />
            </div>
          </AdmissionsField>
          <AdmissionsField id="completedFrom" label="Completed from">
            <div className="h-10 overflow-visible rounded-[2px] border border-[var(--issm-line)] bg-white">
              <AdmissionsDatePicker
                value={draft.completedFrom}
                onChange={(next) => setDraft((prev) => ({ ...prev, completedFrom: next }))}
                placeholder="From date"
                aria-label="Completed from"
              />
            </div>
          </AdmissionsField>
          <AdmissionsField id="completedTo" label="Completed to">
            <div className="h-10 overflow-visible rounded-[2px] border border-[var(--issm-line)] bg-white">
              <AdmissionsDatePicker
                value={draft.completedTo}
                onChange={(next) => setDraft((prev) => ({ ...prev, completedTo: next }))}
                placeholder="To date"
                aria-label="Completed to"
              />
            </div>
          </AdmissionsField>
        </div>
      </AdmissionsModal>
    </div>
  );
}
