"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsBackButton,
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { DataTablePagination } from "@/components/data-table";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { cn } from "@/lib/utils";
import {
  LeadAssignDialog,
  type LeadAssignTarget,
} from "@/components/admissions/lead-assign-dialog";
import type {
  CounsellorInactivityCount,
  InactiveLeadRow,
  LeadInactivityClassification,
} from "@/server/services/admissions/lead-inactivity";
import { admissionLeadDisplayName } from "@/types/admissions";

const BASE = "/admissions/leads/inactive";

const CLASSIFICATION_LABELS: Record<LeadInactivityClassification, string> = {
  NO_ACTION_SINCE_ASSIGNMENT: "No action since assignment",
  CONTACT_NO_PROGRESS: "Contact without progress",
  FOLLOW_UP_OVERDUE: "Follow-up overdue",
  SCHEDULED_FUTURE_FOLLOW_UP: "Scheduled follow-up",
  RECENTLY_PROGRESSED: "Recently progressed",
};

function classificationTone(
  value: LeadInactivityClassification,
): "danger" | "warning" | "neutral" | "info" {
  switch (value) {
    case "FOLLOW_UP_OVERDUE":
      return "danger";
    case "NO_ACTION_SINCE_ASSIGNMENT":
    case "CONTACT_NO_PROGRESS":
      return "warning";
    default:
      return "neutral";
  }
}

type StaffOption = { id: string; full_name: string; email: string; role_code: string };

export function LeadInactivityWorkspace({
  rows,
  total,
  page,
  pageSize,
  days,
  byCounsellor,
  counsellorUserId,
  staffOptions,
  institutionId,
  canAssignLeads = false,
  configured,
  loadError,
  timeZone,
  dayOptions,
}: {
  rows: InactiveLeadRow[];
  total: number;
  page: number;
  pageSize: number;
  days: number;
  byCounsellor: CounsellorInactivityCount[];
  counsellorUserId: string | null;
  staffOptions: StaffOption[];
  institutionId: string;
  canAssignLeads?: boolean;
  configured: boolean;
  loadError?: string;
  timeZone: string | null;
  dayOptions: number[];
}) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [assignOpen, setAssignOpen] = useState<LeadAssignTarget | null>(null);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function hrefFor(patch: {
    days?: number;
    counsellorUserId?: string | null;
    page?: number;
    pageSize?: number;
  }) {
    const params = new URLSearchParams();
    params.set("days", String(patch.days ?? days));
    const counsellor =
      patch.counsellorUserId === undefined ? counsellorUserId : patch.counsellorUserId;
    if (counsellor) params.set("counsellorUserId", counsellor);
    params.set("page", String(patch.page ?? page));
    params.set("pageSize", String(patch.pageSize ?? pageSize));
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allOnPageSelected = rows.length > 0 && rows.every((row) => selectedIds.has(row.id));

  const counsellorLabel = useMemo(() => {
    if (!counsellorUserId) return null;
    return (
      byCounsellor.find((row) => row.counsellorUserId === counsellorUserId)?.counsellorName ??
      staffOptions.find((s) => s.id === counsellorUserId)?.full_name ??
      "Selected counsellor"
    );
  }, [byCounsellor, counsellorUserId, staffOptions]);

  return (
    <div className="max-w-full min-w-0 space-y-4 overflow-x-hidden px-3 pb-6 sm:px-0">
      <AdmissionsPageHeader
        title="Inactive assigned leads"
        leading={<AdmissionsBackButton fallbackHref="/admissions/leads" />}
        meta={
          <p className="m-0 text-[11px] text-[var(--issm-muted)]">
            Manual review only — nothing is auto-reassigned from this view.
          </p>
        }
      />

      {!configured ? (
        <AdmissionsErrorState
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load inactive leads"
          description={loadError}
          onRetry={() => router.refresh()}
          retryLabel="Retry"
        />
      ) : null}

      <AdmissionsSectionCard title="Inactivity threshold" description="Leads with no activity within the selected window.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Inactivity days">
          {dayOptions.map((option) => {
            const active = days === option;
            return (
              <Link
                key={option}
                href={hrefFor({ days: option, page: 1 })}
                className={cn(
                  "inline-flex min-h-9 items-center rounded-lg border px-3 text-xs font-semibold no-underline",
                  active
                    ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-ink)]"
                    : "border-[var(--issm-line)] bg-[var(--issm-surface)] text-[var(--issm-muted)] hover:border-[var(--issm-brand)]/40",
                )}
              >
                {option} days
              </Link>
            );
          })}
        </div>
      </AdmissionsSectionCard>

      {byCounsellor.length > 0 ? (
        <AdmissionsSectionCard
          title="Workload by counsellor"
          description="Inactive lead counts for the current threshold (actionable rows only)."
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <Link
              href={hrefFor({ counsellorUserId: null, page: 1 })}
              className={cn(
                "rounded-lg border px-3 py-2 no-underline",
                !counsellorUserId
                  ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)]"
                  : "border-[var(--issm-line)] bg-[var(--issm-surface)] hover:border-[var(--issm-brand)]/35",
              )}
            >
              <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                All counsellors
              </p>
              <p className="m-0 mt-1 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
                {byCounsellor.reduce((sum, row) => sum + row.inactiveCount, 0)}
              </p>
            </Link>
            {byCounsellor.map((row) => {
              const active = counsellorUserId === row.counsellorUserId;
              return (
                <Link
                  key={row.counsellorUserId}
                  href={hrefFor({ counsellorUserId: row.counsellorUserId, page: 1 })}
                  className={cn(
                    "rounded-lg border px-3 py-2 no-underline",
                    active
                      ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)]"
                      : "border-[var(--issm-line)] bg-[var(--issm-surface)] hover:border-[var(--issm-brand)]/35",
                  )}
                >
                  <p className="m-0 truncate text-sm font-semibold text-[var(--issm-ink)]">
                    {row.counsellorName}
                  </p>
                  <p className="m-0 mt-1 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
                    {row.inactiveCount}
                  </p>
                </Link>
              );
            })}
          </div>
        </AdmissionsSectionCard>
      ) : null}

      {counsellorLabel ? (
        <p className="m-0 text-xs text-[var(--issm-muted)]">
          Filtered to <span className="font-semibold text-[var(--issm-ink)]">{counsellorLabel}</span>.{" "}
          <Link href={hrefFor({ counsellorUserId: null, page: 1 })} className="font-semibold text-[var(--issm-brand-dark)]">
            Clear
          </Link>
        </p>
      ) : null}

      {Boolean(canAssignLeads) && selectedIds.size > 0 ? (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--issm-brand)]/30 bg-[var(--issm-surface)] px-3 py-2.5 shadow-lg">
          <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
            {selectedIds.size} lead{selectedIds.size === 1 ? "" : "s"} selected
          </p>
          <Button
            type="button"
            size="sm"
            onClick={() =>
              setAssignOpen({
                mode: "bulk",
                leadIds: Array.from(selectedIds),
                fromCounsellorUserId: counsellorUserId ?? undefined,
                assignedCount: selectedIds.size,
                unassignedCount: 0,
              })
            }
          >
            Reassign selected
          </Button>
        </div>
      ) : null}

      {rows.length === 0 && !loadError ? (
        <AdmissionsEmptyState
          title="No inactive leads"
          description={`No assigned leads matched the ${days}-day inactivity criteria.`}
        />
      ) : (
        <AdmissionsSectionCard title="Inactive portfolio" className="min-w-0 overflow-hidden p-0 sm:p-0">
          <div className="overflow-x-auto">
            <AdmissionsDataTable stickyHeader className="[&_table]:min-w-[720px]">
              <thead>
                <tr>
                  <th className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={allOnPageSelected}
                      onChange={() => {
                        if (allOnPageSelected) {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            rows.forEach((row) => next.delete(row.id));
                            return next;
                          });
                        } else {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            rows.forEach((row) => next.add(row.id));
                            return next;
                          });
                        }
                      }}
                    />
                  </th>
                  <th>Lead</th>
                  <th>Counsellor</th>
                  <th>Assigned</th>
                  <th>Last activity</th>
                  <th>Days</th>
                  <th>Classification</th>
                  <th>Follow-ups</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const selected = selectedIds.has(row.id);
                  return (
                    <tr key={row.id} className={selected ? "bg-[var(--issm-brand-soft)]/40" : undefined}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.lead_number}`}
                          checked={selected}
                          onChange={() => toggleRow(row.id)}
                        />
                      </td>
                      <td>
                        <Link
                          href={`/admissions/leads?desk=${row.id}`}
                          className="block text-sm font-semibold text-[var(--issm-brand-dark)] no-underline hover:underline"
                        >
                          {admissionLeadDisplayName(row)}
                        </Link>
                        <span className="text-[11px] text-[var(--issm-muted)]">{row.lead_number}</span>
                      </td>
                      <td className="text-sm">{row.assigned_to_name ?? "—"}</td>
                      <td className="text-xs whitespace-nowrap">
                        {formatAdmissionDateTime(row.assigned_at, timeZone)}
                      </td>
                      <td className="text-xs whitespace-nowrap">
                        {formatAdmissionDateTime(row.last_activity_at, timeZone)}
                      </td>
                      <td className="text-sm font-semibold tabular-nums">{row.inactivity_days}</td>
                      <td>
                        <AdmissionsStatusBadge
                          label={CLASSIFICATION_LABELS[row.classification]}
                          tone={classificationTone(row.classification)}
                        />
                      </td>
                      <td className="text-xs">
                        <span className="block">{row.open_followup_count} open</span>
                        {row.overdue_followup_count > 0 ? (
                          <span className="block font-semibold text-red-700">
                            {row.overdue_followup_count} overdue
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </AdmissionsDataTable>
          </div>
          <DataTablePagination
            page={page}
            pageSize={pageSize}
            total={total}
            totalPages={totalPages}
            onPageChange={(next) => router.push(hrefFor({ page: next }))}
          />
        </AdmissionsSectionCard>
      )}

      {canAssignLeads ? (
        <LeadAssignDialog
          open={Boolean(assignOpen)}
          onClose={() => {
            setAssignOpen(null);
            setSelectedIds(new Set());
          }}
          target={assignOpen}
          staffOptions={staffOptions}
          institutionId={institutionId}
        />
      ) : null}
    </div>
  );
}
