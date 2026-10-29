"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Filter } from "lucide-react";
import { DataTablePagination } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsModal,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  COUNSELLING_QUEUE_STATUS_LABELS,
  COUNSELLING_QUEUE_STATUSES,
  COUNSELLING_UNIVERSITY_UNSET,
  type CounsellingQueueStatus,
} from "@/lib/admissions/counselling-queue";
import type { AdmissionCounsellorDiscussionListItem } from "@/types/admissions";

type StaffOption = { id: string; full_name: string; email: string };
type ProgrammeOption = { id: string; code: string; name: string };
type IntakeOption = { id: string; code: string; name: string };
type UniversityOption = { id: string; code: string; name: string };

type CounsellingFilters = {
  status: CounsellingQueueStatus;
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
  status: CounsellingQueueStatus;
  programmeId: string;
  counsellorId: string;
  intakeId: string;
  scheduledFrom: string;
  scheduledTo: string;
  completedFrom: string;
  completedTo: string;
};

const BASE = "/admissions/counselling";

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
  status: CounsellingQueueStatus,
): "success" | "danger" | "info" | "warning" | "neutral" {
  if (status === "COMPLETED") return "success";
  if (status === "CANCELLED") return "danger";
  if (status === "SCHEDULED") return "info";
  return "warning";
}

function draftFromFilters(filters: CounsellingFilters): AdvancedDraft {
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

function countAdvancedFilters(filters: CounsellingFilters) {
  let count = 0;
  if (filters.programmeId) count += 1;
  if (filters.counsellorId) count += 1;
  if (filters.intakeId) count += 1;
  if (filters.scheduledFrom || filters.scheduledTo) count += 1;
  if (filters.completedFrom || filters.completedTo) count += 1;
  return count;
}

export function AdmissionsCounsellingWorkspace({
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
  roleLabel,
}: {
  items: AdmissionCounsellorDiscussionListItem[];
  total: number;
  counts: Record<CounsellingQueueStatus, number>;
  filters: CounsellingFilters;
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
  const [searchDraft, setSearchDraft] = useState(filters.search);

  function hrefFor(next: Partial<CounsellingFilters>) {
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
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<CounsellingFilters> }> = [];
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
          title: "No counselling records match these filters.",
          description: "Try adjusting university, search, or advanced filters.",
        }
      : {
          title: `No ${COUNSELLING_QUEUE_STATUS_LABELS[filters.status].toLowerCase()} students`,
          description: "Students appear here when they reach Round 3 counselling.",
        };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-xs text-[var(--issm-muted)]">{roleLabel}</p>
      </div>

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect Supabase before using the counselling workspace."
        />
      ) : null}
      {loadError ? (
        <AdmissionsEmptyState title="Unable to load counselling" description={loadError} />
      ) : null}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {COUNSELLING_QUEUE_STATUSES.map((status) => (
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
              {COUNSELLING_QUEUE_STATUS_LABELS[status]}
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
            <option value={COUNSELLING_UNIVERSITY_UNSET}>University Not Set</option>
            {universities.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </AdmissionsField>
        <AdmissionsField id="counsellingSearch" label="Search" className="min-w-0 w-full basis-full sm:min-w-[200px] sm:w-auto sm:flex-[2]">
          <form
            className="flex min-w-0 flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              router.push(hrefFor({ search: searchDraft.trim(), page: 1 }));
            }}
          >
            <Input
              id="counsellingSearch"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Student, application, email…"
              className="h-11 min-w-0 flex-1 sm:h-9"
            />
            <Button type="submit" size="sm" variant="outline" className="h-11 sm:h-9">
              Search
            </Button>
          </form>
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

      {!loadError && configured && items.length === 0 ? (
        <AdmissionsEmptyState title={emptyCopy.title} description={emptyCopy.description} />
      ) : null}

      {items.length > 0 ? (
        <AdmissionsDataTable
          className="[&_table]:min-w-[720px]"
          cards={items.map((row) => (
            <li
              key={row.application_id}
              className="min-w-0 rounded-lg border border-[var(--issm-line)] bg-white p-3"
            >
              <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">{row.student_name}</p>
              <p className="m-0 mt-0.5 font-mono text-[11px] text-[var(--issm-muted)]">
                {row.application_number}
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Programme</dt>
                  <dd className="m-0 truncate">
                    {row.programme_code ? `${row.programme_code} — ${row.programme_name}` : "—"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Counsellor</dt>
                  <dd className="m-0 truncate">{row.assigned_counsellor_name ?? "—"}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Scheduled</dt>
                  <dd className="m-0">{formatDateTime(row.scheduled_at)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Next action</dt>
                  <dd className="m-0 truncate">{row.next_action}</dd>
                </div>
              </dl>
              <div className="mt-2">
                <AdmissionsStatusBadge
                  label={COUNSELLING_QUEUE_STATUS_LABELS[row.queue_status]}
                  tone={toneForQueueStatus(row.queue_status)}
                />
              </div>
              <Button asChild size="sm" variant="outline" className="mt-3 h-11">
                <Link href={`/admissions/applications/${row.application_id}?tab=counselling`}>
                  Open
                </Link>
              </Button>
            </li>
          ))}
        >
          <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
            <tr>
              <th className="px-3 py-2 font-semibold">Student</th>
              <th className="px-3 py-2 font-semibold">Application</th>
              <th className="hidden px-3 py-2 font-semibold md:table-cell">Programme</th>
              <th className="hidden px-3 py-2 font-semibold lg:table-cell">University</th>
              <th className="hidden px-3 py-2 font-semibold md:table-cell">Counsellor</th>
              <th className="px-3 py-2 font-semibold">Scheduled</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="hidden px-3 py-2 font-semibold xl:table-cell">Next Action</th>
              <th className="px-3 py-2 font-semibold">Open</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr
                key={row.application_id}
                className="border-b border-[var(--issm-line)]/70 last:border-0"
              >
                <td className="px-3 py-2.5 font-medium text-[var(--issm-ink)]">
                  {row.student_name}
                </td>
                <td className="px-3 py-2.5 tabular-nums text-[var(--issm-muted)]">
                  {row.application_number}
                </td>
                <td className="hidden px-3 py-2.5 md:table-cell">
                  {row.programme_code
                    ? `${row.programme_code} — ${row.programme_name}`
                    : "—"}
                </td>
                <td className="hidden px-3 py-2.5 lg:table-cell">
                  {row.awarding_university_name ?? (
                    <span className="text-[var(--issm-amber)]">Not set</span>
                  )}
                </td>
                <td className="hidden px-3 py-2.5 md:table-cell">
                  {row.assigned_counsellor_name ?? "—"}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap text-[var(--issm-muted)]">
                  {formatDateTime(row.scheduled_at)}
                </td>
                <td className="px-3 py-2.5">
                  <AdmissionsStatusBadge
                    label={COUNSELLING_QUEUE_STATUS_LABELS[row.queue_status]}
                    tone={toneForQueueStatus(row.queue_status)}
                  />
                </td>
                <td className="hidden px-3 py-2.5 text-[var(--issm-muted)] xl:table-cell">
                  {row.next_action}
                </td>
                <td className="px-3 py-2.5">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/admissions/applications/${row.application_id}?tab=counselling`}>
                      Open
                    </Link>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </AdmissionsDataTable>
      ) : null}

      {configured && !loadError ? (
        <DataTablePagination
          page={filters.page}
          totalPages={totalPages}
          total={total}
          pageSize={filters.pageSize}
          getPageHref={(nextPage) => hrefFor({ page: nextPage })}
          getPageSizeHref={(size) => hrefFor({ page: 1, pageSize: size })}
          alwaysShow
        />
      ) : null}

      <AdmissionsModal
        open={filtersOpen}
        onClose={closeFilters}
        title="Counselling filters"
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
          <AdmissionsField id="filterStatus" label="Counselling Status">
            <select
              id="filterStatus"
              className={admissionsControlClassName}
              value={draft.status}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  status: event.target.value as CounsellingQueueStatus,
                }))
              }
            >
              {COUNSELLING_QUEUE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {COUNSELLING_QUEUE_STATUS_LABELS[status]}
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
            <Input
              id="scheduledFrom"
              type="date"
              value={draft.scheduledFrom}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, scheduledFrom: event.target.value }))
              }
            />
          </AdmissionsField>
          <AdmissionsField id="scheduledTo" label="Scheduled to">
            <Input
              id="scheduledTo"
              type="date"
              value={draft.scheduledTo}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, scheduledTo: event.target.value }))
              }
            />
          </AdmissionsField>
          <AdmissionsField id="completedFrom" label="Completed from">
            <Input
              id="completedFrom"
              type="date"
              value={draft.completedFrom}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, completedFrom: event.target.value }))
              }
            />
          </AdmissionsField>
          <AdmissionsField id="completedTo" label="Completed to">
            <Input
              id="completedTo"
              type="date"
              value={draft.completedTo}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, completedTo: event.target.value }))
              }
            />
          </AdmissionsField>
        </div>
      </AdmissionsModal>
    </div>
  );
}
