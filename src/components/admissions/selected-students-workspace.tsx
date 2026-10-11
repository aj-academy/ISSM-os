"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Filter } from "lucide-react";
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
  SELECTED_OFFER_BUCKET_LABELS,
  SELECTED_OFFER_BUCKETS,
  SELECTED_STUDENT_SCOPE_LABELS,
  SELECTED_UNIVERSITY_UNSET,
  type SelectedOfferBucket,
  type SelectedStudentScope,
} from "@/lib/admissions/selected-students-queue";
import type { AdmissionSelectedStudentListItem } from "@/types/admissions";
import { ADMISSION_OFFER_STATUS_LABELS } from "@/types/admissions";

type StaffOption = { id: string; full_name: string; email: string };
type ProgrammeOption = { id: string; code: string; name: string };
type IntakeOption = { id: string; code: string; name: string };
type UniversityOption = { id: string; code: string; name: string };

type SelectedStudentsFilters = {
  scope: SelectedStudentScope;
  offerBucket: "" | SelectedOfferBucket;
  search: string;
  awardingUniversityId: string;
  programmeId: string;
  counsellorId: string;
  intakeId: string;
  selectedFrom: string;
  selectedTo: string;
  page: number;
  pageSize: number;
};

type AdvancedDraft = {
  scope: SelectedStudentScope;
  offerBucket: "" | SelectedOfferBucket;
  programmeId: string;
  counsellorId: string;
  intakeId: string;
  selectedFrom: string;
  selectedTo: string;
};

type SelectedStudentsCounts = {
  ACTIVE: number;
  HISTORY: number;
  AWAITING_OFFER: number;
  OFFER_OPEN: number;
  OFFER_ACCEPTED: number;
};

const BASE = "/admissions/selected";

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function draftFromFilters(filters: SelectedStudentsFilters): AdvancedDraft {
  return {
    scope: filters.scope,
    offerBucket: filters.offerBucket,
    programmeId: filters.programmeId,
    counsellorId: filters.counsellorId,
    intakeId: filters.intakeId,
    selectedFrom: filters.selectedFrom,
    selectedTo: filters.selectedTo,
  };
}

function countAdvancedFilters(filters: SelectedStudentsFilters) {
  let count = 0;
  if (filters.programmeId) count += 1;
  if (filters.counsellorId) count += 1;
  if (filters.intakeId) count += 1;
  if (filters.selectedFrom || filters.selectedTo) count += 1;
  if (filters.scope === "HISTORY") count += 1;
  if (filters.offerBucket) count += 1;
  return count;
}

function offerStatusLabel(status: AdmissionSelectedStudentListItem["offer_status"]) {
  if (!status) return "No offer";
  return ADMISSION_OFFER_STATUS_LABELS[status] ?? status;
}

function toneForOfferBucket(
  bucket: SelectedOfferBucket,
): "success" | "danger" | "info" | "warning" | "neutral" {
  if (bucket === "OFFER_ACCEPTED") return "success";
  if (bucket === "OFFER_OPEN") return "info";
  return "warning";
}

function toneForConfirmation(label: string): "success" | "danger" | "info" | "warning" | "neutral" {
  if (label === "Confirmed" || label === "Handed over") return "success";
  if (label === "Confirmation cancelled") return "danger";
  return "neutral";
}

export function AdmissionsSelectedStudentsWorkspace({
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
  items: AdmissionSelectedStudentListItem[];
  total: number;
  counts: SelectedStudentsCounts;
  filters: SelectedStudentsFilters;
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

  function hrefFor(next: Partial<SelectedStudentsFilters>) {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    params.set("scope", merged.scope);
    if (merged.offerBucket) params.set("offerBucket", merged.offerBucket);
    if (merged.search) params.set("search", merged.search);
    if (merged.awardingUniversityId) {
      params.set("awardingUniversityId", merged.awardingUniversityId);
    }
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.counsellorId) params.set("counsellorId", merged.counsellorId);
    if (merged.intakeId) params.set("intakeId", merged.intakeId);
    if (merged.selectedFrom) params.set("selectedFrom", merged.selectedFrom);
    if (merged.selectedTo) params.set("selectedTo", merged.selectedTo);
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
        offerBucket: draft.scope === "HISTORY" ? "" : draft.offerBucket,
        page: 1,
      }),
    );
  }

  function resetFilters() {
    setDraft({
      scope: filters.scope,
      offerBucket: "",
      programmeId: "",
      counsellorId: "",
      intakeId: "",
      selectedFrom: "",
      selectedTo: "",
    });
  }

  const activeFilterCount = countAdvancedFilters(filters);
  const hasAdvancedFilters = activeFilterCount > 0;
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<SelectedStudentsFilters> }> =
      [];
    if (filters.scope === "HISTORY") {
      chips.push({
        key: "scope",
        label: "View: Selected History",
        clear: { scope: "ACTIVE", offerBucket: "", page: 1 },
      });
    }
    if (filters.offerBucket) {
      chips.push({
        key: "offerBucket",
        label: `Offer: ${SELECTED_OFFER_BUCKET_LABELS[filters.offerBucket]}`,
        clear: { offerBucket: "", page: 1 },
      });
    }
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
    if (filters.selectedFrom || filters.selectedTo) {
      chips.push({
        key: "selected",
        label: `Selected: ${filters.selectedFrom || "…"} → ${filters.selectedTo || "…"}`,
        clear: { selectedFrom: "", selectedTo: "", page: 1 },
      });
    }
    return chips;
  }, [filters, programmes, staffOptions, intakes]);

  const emptyCopy =
    hasAdvancedFilters || filters.search || filters.awardingUniversityId
      ? {
          title: "No selected students match these filters.",
          description: "Try adjusting university, search, or advanced filters.",
        }
      : filters.scope === "HISTORY"
        ? {
            title: "No selected history yet",
            description:
              "Confirmed, handed-over, or cancelled selected applications appear here.",
          }
        : {
            title: "No selected students awaiting confirmation",
            description:
              "Students appear here after a SELECTED decision and before admission confirmation.",
          };

  const kpiCards: Array<{
    key: string;
    label: string;
    value: number;
    href: string;
    active: boolean;
  }> = [
    {
      key: "ACTIVE",
      label: SELECTED_STUDENT_SCOPE_LABELS.ACTIVE,
      value: counts.ACTIVE,
      href: hrefFor({ scope: "ACTIVE", offerBucket: "", page: 1 }),
      active: filters.scope === "ACTIVE" && !filters.offerBucket,
    },
    ...SELECTED_OFFER_BUCKETS.map((bucket) => ({
      key: bucket,
      label: SELECTED_OFFER_BUCKET_LABELS[bucket],
      value: counts[bucket],
      href: hrefFor({ scope: "ACTIVE", offerBucket: bucket, page: 1 }),
      active: filters.scope === "ACTIVE" && filters.offerBucket === bucket,
    })),
    {
      key: "HISTORY",
      label: SELECTED_STUDENT_SCOPE_LABELS.HISTORY,
      value: counts.HISTORY,
      href: hrefFor({ scope: "HISTORY", offerBucket: "", page: 1 }),
      active: filters.scope === "HISTORY",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-xs text-[var(--issm-muted)]">{roleLabel}</p>
      </div>

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect Supabase before using the selected students workspace."
        />
      ) : null}
      {loadError ? (
        <AdmissionsEmptyState title="Unable to load selected students" description={loadError} />
      ) : null}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        {kpiCards.map((card) => (
          <Link
            key={card.key}
            href={card.href}
            className={
              card.active
                ? "rounded-lg border border-[var(--issm-brand)]/40 border-l-4 border-l-[var(--issm-brand)] bg-[var(--issm-brand-soft)] px-3 py-2 no-underline"
                : "rounded-lg border border-[var(--issm-line)] border-l-4 border-l-[var(--issm-navy)] bg-white px-3 py-2 no-underline"
            }
          >
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              {card.label}
            </p>
            <p className="m-0 mt-1 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
              {card.value}
            </p>
          </Link>
        ))}
      </div>

      <AdmissionsFilterBar className="items-end">
        <AdmissionsField id="awardingUniversityId" label="University" className="min-w-[180px] flex-1">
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
            <option value={SELECTED_UNIVERSITY_UNSET}>University Not Set</option>
            {universities.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </AdmissionsField>
        <AdmissionsField id="selectedStudentsSearch" label="Search" className="min-w-[200px] flex-[2]">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              router.push(hrefFor({ search: searchDraft.trim(), page: 1 }));
            }}
          >
            <Input
              id="selectedStudentsSearch"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Student, application, email…"
              className="h-9"
            />
            <Button type="submit" size="sm" variant="outline">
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
                scope: "ACTIVE",
                offerBucket: "",
                programmeId: "",
                counsellorId: "",
                intakeId: "",
                selectedFrom: "",
                selectedTo: "",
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
        <AdmissionsDataTable className="[&_table]:min-w-[860px]">
          <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
            <tr>
              <th className="px-3 py-2 font-semibold">Student</th>
              <th className="px-3 py-2 font-semibold">Application</th>
              <th className="hidden px-3 py-2 font-semibold md:table-cell">Programme</th>
              <th className="hidden px-3 py-2 font-semibold lg:table-cell">University</th>
              <th className="hidden px-3 py-2 font-semibold md:table-cell">Selection Date</th>
              <th className="px-3 py-2 font-semibold">Offer Status</th>
              <th className="px-3 py-2 font-semibold">Confirmation</th>
              <th className="hidden px-3 py-2 font-semibold xl:table-cell">Counsellor</th>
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
                <td className="hidden px-3 py-2.5 whitespace-nowrap text-[var(--issm-muted)] md:table-cell">
                  {formatDate(row.selection_decided_at)}
                </td>
                <td className="px-3 py-2.5">
                  <AdmissionsStatusBadge
                    label={offerStatusLabel(row.offer_status)}
                    tone={toneForOfferBucket(row.offer_bucket)}
                  />
                </td>
                <td className="px-3 py-2.5">
                  <AdmissionsStatusBadge
                    label={row.confirmation_label}
                    tone={toneForConfirmation(row.confirmation_label)}
                  />
                </td>
                <td className="hidden px-3 py-2.5 xl:table-cell">
                  {row.assigned_counsellor_name ?? "—"}
                </td>
                <td className="hidden px-3 py-2.5 text-[var(--issm-muted)] xl:table-cell">
                  {row.next_action}
                </td>
                <td className="px-3 py-2.5">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/admissions/applications/${row.application_id}?tab=selection`}>
                      Open
                    </Link>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </AdmissionsDataTable>
      ) : null}

      {total > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--issm-muted)]">
          <p className="m-0">
            Showing {(filters.page - 1) * filters.pageSize + 1}–
            {Math.min(filters.page * filters.pageSize, total)} of {total}
          </p>
          <div className="flex gap-2">
            <Button asChild size="sm" variant="outline" disabled={filters.page <= 1}>
              <Link
                href={hrefFor({ page: Math.max(1, filters.page - 1) })}
                aria-disabled={filters.page <= 1}
                className={filters.page <= 1 ? "pointer-events-none opacity-50" : undefined}
              >
                Previous
              </Link>
            </Button>
            <span className="inline-flex items-center px-1">
              Page {filters.page} / {totalPages}
            </span>
            <Button
              asChild
              size="sm"
              variant="outline"
              disabled={filters.page >= totalPages}
            >
              <Link
                href={hrefFor({ page: Math.min(totalPages, filters.page + 1) })}
                aria-disabled={filters.page >= totalPages}
                className={
                  filters.page >= totalPages ? "pointer-events-none opacity-50" : undefined
                }
              >
                Next
              </Link>
            </Button>
          </div>
        </div>
      ) : null}

      <AdmissionsModal
        open={filtersOpen}
        onClose={closeFilters}
        title="Selected students filters"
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
          <AdmissionsField id="filterScope" label="Register view">
            <select
              id="filterScope"
              className={admissionsControlClassName}
              value={draft.scope}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  scope: event.target.value as SelectedStudentScope,
                  offerBucket:
                    event.target.value === "HISTORY" ? "" : prev.offerBucket,
                }))
              }
            >
              <option value="ACTIVE">{SELECTED_STUDENT_SCOPE_LABELS.ACTIVE}</option>
              <option value="HISTORY">{SELECTED_STUDENT_SCOPE_LABELS.HISTORY}</option>
            </select>
          </AdmissionsField>
          <AdmissionsField id="filterOfferBucket" label="Offer Status">
            <select
              id="filterOfferBucket"
              className={admissionsControlClassName}
              value={draft.offerBucket}
              disabled={draft.scope === "HISTORY"}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  offerBucket: event.target.value as "" | SelectedOfferBucket,
                }))
              }
            >
              <option value="">All offer statuses</option>
              {SELECTED_OFFER_BUCKETS.map((bucket) => (
                <option key={bucket} value={bucket}>
                  {SELECTED_OFFER_BUCKET_LABELS[bucket]}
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
          <AdmissionsField id="selectedFrom" label="Selection from">
            <Input
              id="selectedFrom"
              type="date"
              value={draft.selectedFrom}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, selectedFrom: event.target.value }))
              }
            />
          </AdmissionsField>
          <AdmissionsField id="selectedTo" label="Selection to">
            <Input
              id="selectedTo"
              type="date"
              value={draft.selectedTo}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, selectedTo: event.target.value }))
              }
            />
          </AdmissionsField>
        </div>
      </AdmissionsModal>
    </div>
  );
}
