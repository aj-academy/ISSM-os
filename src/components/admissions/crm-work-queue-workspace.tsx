"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsFilterBar,
  AdmissionsModal,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  cancelCrmTaskAction,
  cancelFollowupAction,
  completeCrmTaskAction,
  completeFollowupAction,
  rescheduleFollowupAction,
  type AdmissionsCrmActionResult,
} from "@/server/actions/admissions-crm";
import type { AdmissionAwaitingFirstContactLead } from "@/server/services/admissions/work-queue";
import {
  ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS,
  ADMISSION_LEAD_FOLLOWUP_TYPES,
  type AdmissionWorkQueueItem,
} from "@/types/admissions";

type StaffOption = { id: string; full_name: string; email: string };
type ProgrammeOption = { id: string; code: string; name: string };

type WorkQueueFilters = {
  scope: "MY" | "TEAM";
  bucket: "TODAY" | "OVERDUE" | "UPCOMING" | "COMPLETED";
  counsellorId: string;
  programmeId: string;
  activityType: "FOLLOW_UP" | "TASK" | "ALL";
  date: string;
  followUpType?: string;
};

type AdvancedDraft = {
  activityType: "FOLLOW_UP" | "TASK" | "ALL";
  followUpType: string;
  date: string;
  programmeId: string;
  counsellorId: string;
};

const BASE = "/admissions/work";

const EMPTY_ADVANCED: AdvancedDraft = {
  activityType: "ALL",
  followUpType: "",
  date: "",
  programmeId: "",
  counsellorId: "",
};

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

function toneForItemStatus(status: string): "success" | "danger" | "info" | "neutral" {
  if (status === "COMPLETED") return "success";
  if (status === "CANCELLED") return "danger";
  if (status === "OPEN" || status === "IN_PROGRESS") return "info";
  return "neutral";
}

function draftFromFilters(filters: WorkQueueFilters): AdvancedDraft {
  return {
    activityType: filters.activityType,
    followUpType: filters.followUpType && filters.followUpType !== "ALL" ? filters.followUpType : "",
    date: filters.date ?? "",
    programmeId: filters.programmeId,
    counsellorId: filters.counsellorId,
  };
}

function countAdvancedFilters(filters: Pick<WorkQueueFilters, keyof AdvancedDraft>) {
  let count = 0;
  if (filters.activityType && filters.activityType !== "ALL") count += 1;
  if (filters.followUpType && filters.followUpType !== "ALL") count += 1;
  if (filters.date) count += 1;
  if (filters.programmeId) count += 1;
  if (filters.counsellorId) count += 1;
  return count;
}

export function AdmissionsCrmWorkQueueWorkspace({
  items,
  awaitingFirstContact = { items: [], slaMinutes: null },
  counts,
  filters,
  staffOptions,
  programmes = [],
  canManageLeadOps,
  configured,
  loadError,
  accessDenied,
  secondaryError,
  roleLabel,
}: {
  items: AdmissionWorkQueueItem[];
  awaitingFirstContact?: {
    items: AdmissionAwaitingFirstContactLead[];
    slaMinutes: number | null;
  };
  counts: { TODAY: number; OVERDUE: number; UPCOMING: number; COMPLETED: number };
  filters: WorkQueueFilters;
  staffOptions: StaffOption[];
  programmes?: ProgrammeOption[];
  institutionId?: string;
  canManageLeadOps: boolean;
  configured: boolean;
  loadError?: string;
  accessDenied?: string;
  /** Non-fatal panel/filter enrichment failure — queue data may still be valid. */
  secondaryError?: string;
  roleLabel: string;
}) {
  const router = useRouter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<AdvancedDraft>(() => draftFromFilters(filters));

  const [followupQuickResult, followupQuickAction, followupQuickPending] = useActionState(
    async (
      _prev: AdmissionsCrmActionResult | null,
      formData: FormData,
    ): Promise<AdmissionsCrmActionResult> => {
      const intent = String(formData.get("intent") ?? "");
      let result: AdmissionsCrmActionResult;
      if (intent === "complete") result = await completeFollowupAction(formData);
      else if (intent === "reschedule") result = await rescheduleFollowupAction(formData);
      else result = await cancelFollowupAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(followupQuickResult);

  const [taskQuickResult, taskQuickAction, taskQuickPending] = useActionState(
    async (
      _prev: AdmissionsCrmActionResult | null,
      formData: FormData,
    ): Promise<AdmissionsCrmActionResult> => {
      const intent = String(formData.get("intent") ?? "");
      const result =
        intent === "complete"
          ? await completeCrmTaskAction(formData)
          : await cancelCrmTaskAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(taskQuickResult);

  function hrefFor(next: Partial<WorkQueueFilters>) {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    params.set("scope", merged.scope);
    params.set("bucket", merged.bucket);
    if (merged.counsellorId) params.set("counsellorId", merged.counsellorId);
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.activityType && merged.activityType !== "ALL") {
      params.set("activityType", merged.activityType);
    }
    if (merged.date) params.set("date", merged.date);
    if (merged.followUpType && merged.followUpType !== "ALL") {
      params.set("followUpType", merged.followUpType);
    }
    return `${BASE}?${params.toString()}`;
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
    const next: Partial<WorkQueueFilters> = {
      activityType: draft.activityType,
      followUpType: draft.followUpType || undefined,
      date: draft.date,
      programmeId: draft.programmeId,
      counsellorId: canManageLeadOps && filters.scope === "TEAM" ? draft.counsellorId : "",
    };
    setFiltersOpen(false);
    router.push(hrefFor(next));
  }

  function clearAllApplied() {
    setFiltersOpen(false);
    router.push(
      hrefFor({
        activityType: "ALL",
        followUpType: undefined,
        date: "",
        programmeId: "",
        counsellorId: "",
      }),
    );
  }

  const visibleItems =
    filters.followUpType && filters.followUpType !== "ALL"
      ? items.filter(
          (item) =>
            item.activityType === "FOLLOW_UP" && item.followUpType === filters.followUpType,
        )
      : items;

  const activeFilterCount = countAdvancedFilters(filters);
  const hasAdvancedFilters = activeFilterCount > 0;

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<WorkQueueFilters> }> = [];
    if (filters.activityType && filters.activityType !== "ALL") {
      chips.push({
        key: "activityType",
        label: `Activity: ${filters.activityType === "FOLLOW_UP" ? "Follow-ups" : "Tasks"}`,
        clear: { activityType: "ALL" },
      });
    }
    if (filters.followUpType && filters.followUpType !== "ALL") {
      const label =
        ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[
          filters.followUpType as keyof typeof ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS
        ] ?? filters.followUpType;
      chips.push({
        key: "followUpType",
        label: `Type: ${label}`,
        clear: { followUpType: undefined },
      });
    }
    if (filters.date) {
      chips.push({
        key: "date",
        label: `Date: ${filters.date}`,
        clear: { date: "" },
      });
    }
    if (filters.programmeId) {
      const programme = programmes.find((row) => row.id === filters.programmeId);
      chips.push({
        key: "programmeId",
        label: `Programme: ${programme?.code ?? "Selected"}`,
        clear: { programmeId: "" },
      });
    }
    if (filters.counsellorId) {
      const staff = staffOptions.find((row) => row.id === filters.counsellorId);
      chips.push({
        key: "counsellorId",
        label: `Counsellor: ${staff?.full_name ?? "Selected"}`,
        clear: { counsellorId: "" },
      });
    }
    return chips;
  }, [filters, programmes, staffOptions]);

  const buckets = [
    { key: "TODAY" as const, label: "Today", count: counts.TODAY },
    { key: "OVERDUE" as const, label: "Overdue", count: counts.OVERDUE },
    { key: "UPCOMING" as const, label: "Upcoming", count: counts.UPCOMING },
    { key: "COMPLETED" as const, label: "Completed", count: counts.COMPLETED },
  ];

  const isCompletedBucket = filters.bucket === "COMPLETED";

  const bucketEmptyCopy: Record<typeof filters.bucket, { title: string; description: string }> = {
    TODAY: {
      title: "You're clear for today",
      description: "No follow-ups are currently due. Open Leads to pick up new enquiries.",
    },
    OVERDUE: {
      title: "No overdue items",
      description: "All follow-ups and tasks are on time for the current filters.",
    },
    UPCOMING: {
      title: "Nothing upcoming",
      description: "No future follow-ups or tasks match the current filters.",
    },
    COMPLETED: {
      title: "No completed items",
      description: "Completed follow-ups and tasks will appear here once finished.",
    },
  };
  const emptyCopy = hasAdvancedFilters
    ? {
        title: "No work items match these filters.",
        description: "Try adjusting or clearing advanced filters to see more work.",
      }
    : bucketEmptyCopy[filters.bucket];

  const showTeamCounsellor = canManageLeadOps && filters.scope === "TEAM";
  const blockQueueBody = !configured || Boolean(loadError) || Boolean(accessDenied);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 min-w-0 text-xs text-[var(--issm-muted)]">
          Daily workspace · {roleLabel} · {filters.scope === "MY" ? "My Work" : "Team Work"}
        </p>
        {canManageLeadOps ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant={filters.scope === "MY" ? "default" : "outline"}>
              <Link href={hrefFor({ scope: "MY", counsellorId: "" })}>My Work</Link>
            </Button>
            <Button asChild size="sm" variant={filters.scope === "TEAM" ? "default" : "outline"}>
              <Link href={hrefFor({ scope: "TEAM" })}>Team Work</Link>
            </Button>
          </div>
        ) : null}
      </div>

      {!configured ? (
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before using the work queue."
        />
      ) : null}
      {accessDenied ? (
        <AdmissionsErrorState title="Access denied" description={accessDenied} />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load work queue"
          description={loadError}
          onRetry={() => router.refresh()}
          retryLabel="Retry"
        />
      ) : null}
      {!blockQueueBody && secondaryError ? (
        <AdmissionsErrorState
          title="Some work queue panels could not load"
          description={secondaryError}
          onRetry={() => router.refresh()}
          retryLabel="Retry"
        />
      ) : null}

      {blockQueueBody ? null : (
      <>
      <div className="grid grid-cols-2 auto-rows-fr gap-2 lg:grid-cols-5">
        <Link
          href="/admissions/leads?status=NEW"
          className="col-span-2 flex min-h-[4.75rem] h-full flex-col justify-between rounded-lg border border-[var(--issm-line)] border-l-4 border-l-[var(--issm-amber)] bg-white px-3 py-2.5 no-underline lg:col-span-1"
        >
          <p className="m-0 line-clamp-2 min-h-[2.25em] text-[10px] font-semibold uppercase leading-snug tracking-wide text-[var(--issm-muted)]">
            Awaiting First Contact
          </p>
          <p className="m-0 mt-1 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
            {awaitingFirstContact.items.length}
          </p>
        </Link>
        {buckets.map((bucket) => (
          <Link
            key={bucket.key}
            href={hrefFor({ bucket: bucket.key })}
            className={
              filters.bucket === bucket.key
                ? "flex min-h-[4.75rem] h-full flex-col justify-between rounded-lg border border-[var(--issm-brand)]/40 border-l-4 border-l-[var(--issm-brand)] bg-[var(--issm-brand-soft)] px-3 py-2.5 no-underline"
                : "flex min-h-[4.75rem] h-full flex-col justify-between rounded-lg border border-[var(--issm-line)] border-l-4 border-l-[var(--issm-navy)] bg-white px-3 py-2.5 no-underline"
            }
          >
            <p className="m-0 line-clamp-2 min-h-[2.25em] text-[10px] font-semibold uppercase leading-snug tracking-wide text-[var(--issm-muted)]">
              {bucket.key === "TODAY" ? "Due Today" : bucket.label}
            </p>
            <p className="m-0 mt-1 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
              {bucket.count}
            </p>
          </Link>
        ))}
      </div>

      <AdmissionsFilterBar className="items-stretch sm:items-center">
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:flex-1 sm:flex-wrap">
          {buckets.map((bucket) => (
            <Button
              key={bucket.key}
              asChild
              size="sm"
              variant={filters.bucket === bucket.key ? "default" : "outline"}
              className="w-full justify-center sm:w-auto"
            >
              <Link href={hrefFor({ bucket: bucket.key })}>
                {bucket.label} ({bucket.count})
              </Link>
            </Button>
          ))}
        </div>
        <div className="w-full sm:ml-auto sm:w-auto">
          <Button
            type="button"
            size="sm"
            variant={hasAdvancedFilters || filtersOpen ? "default" : "outline"}
            className="w-full sm:w-auto"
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
                activityType: "ALL",
                followUpType: undefined,
                date: "",
                programmeId: "",
                counsellorId: "",
              })}
            >
              Clear All
            </Link>
          </Button>
        </div>
      ) : null}

      {awaitingFirstContact.items.length > 0 && filters.bucket === "TODAY" ? (
        <div className="rounded-lg border border-[var(--issm-line)] bg-white px-3 py-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="m-0 text-xs font-bold text-[var(--issm-ink)]">
              Newly assigned / awaiting first contact
            </p>
            <Button asChild size="sm" variant="ghost">
              <Link href="/admissions/leads?status=NEW">View all</Link>
            </Button>
          </div>
          <ul className="m-0 divide-y divide-[var(--issm-line)] p-0">
            {awaitingFirstContact.items.slice(0, 5).map((lead) => (
              <li
                key={lead.id}
                className="flex list-none flex-wrap items-center justify-between gap-2 py-1.5 text-sm"
              >
                <Link
                  href={`/admissions/leads/${lead.id}`}
                  className="font-semibold text-[var(--issm-ink)] no-underline hover:underline"
                >
                  {lead.leadNumber ? `${lead.leadNumber} · ` : ""}
                  {lead.leadName}
                </Link>
                {lead.operationalState === "SLA_BREACHED" || lead.slaBreached ? (
                  <AdmissionsStatusBadge label="SLA breached" tone="danger" />
                ) : lead.operationalState === "SLA_DUE_SOON" ? (
                  <AdmissionsStatusBadge label="SLA due soon" tone="warning" />
                ) : lead.operationalState === "WITHIN_SLA" ? (
                  <AdmissionsStatusBadge label="Within SLA" tone="info" />
                ) : (
                  <AdmissionsStatusBadge label="Newly assigned" tone="info" />
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {visibleItems.length === 0 ? (
        <AdmissionsEmptyState
          title={emptyCopy.title}
          description={emptyCopy.description}
          action={
            hasAdvancedFilters ? (
              <Button type="button" size="sm" variant="outline" onClick={clearAllApplied}>
                Clear Filters
              </Button>
            ) : (
              <Button asChild size="sm" variant="outline">
                <Link href="/admissions/leads">Open Leads</Link>
              </Button>
            )
          }
        />
      ) : (
        <AdmissionsDataTable>
          <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
            <tr>
              <th className="px-2 py-2 font-semibold">Lead</th>
              <th className="hidden px-2 py-2 font-semibold sm:table-cell">Work Type</th>
              <th className="px-2 py-2 font-semibold">Activity</th>
              <th className="px-2 py-2 font-semibold">Due</th>
              <th className="hidden px-2 py-2 font-semibold md:table-cell">Owner</th>
              <th className="px-2 py-2 font-semibold">Status</th>
              <th className="px-2 py-2 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleItems.map((item) => (
              <tr key={`${item.activityType}-${item.id}`} className="border-b border-[var(--issm-line)]">
                <td className="px-2 py-2.5">
                  {item.leadId ? (
                    <Link
                      href={`/admissions/leads/${item.leadId}`}
                      className="font-semibold text-[var(--issm-ink)] underline-offset-2 hover:underline"
                    >
                      {item.leadNumber ?? item.leadName ?? "Open lead"}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="hidden px-2 py-2.5 sm:table-cell">
                  {item.activityType === "FOLLOW_UP" ? "Follow-up" : "Task"}
                </td>
                <td className="px-2 py-2.5">{item.title}</td>
                <td className="px-2 py-2.5 whitespace-nowrap">{formatDateTime(item.dueAt)}</td>
                <td className="hidden px-2 py-2.5 md:table-cell">{item.ownerName ?? "—"}</td>
                <td className="px-2 py-2.5">
                  <AdmissionsStatusBadge label={item.status} tone={toneForItemStatus(item.status)} />
                </td>
                <td className="px-2 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {item.leadId ? (
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/admissions/leads/${item.leadId}`}>Open</Link>
                      </Button>
                    ) : null}
                    {!isCompletedBucket && item.activityType === "FOLLOW_UP" && item.status === "OPEN" ? (
                      <form data-issm-confirm="save" action={followupQuickAction}>
                        <input type="hidden" name="id" value={item.id} />
                        <input type="hidden" name="intent" value="complete" />
                        <Button type="submit" size="sm" disabled={followupQuickPending}>
                          Complete
                        </Button>
                      </form>
                    ) : null}
                    {!isCompletedBucket &&
                    item.activityType === "TASK" &&
                    (item.status === "OPEN" || item.status === "IN_PROGRESS") ? (
                      <form data-issm-confirm="save" action={taskQuickAction}>
                        <input type="hidden" name="id" value={item.id} />
                        <input type="hidden" name="intent" value="complete" />
                        <Button type="submit" size="sm" disabled={taskQuickPending}>
                          Complete
                        </Button>
                      </form>
                    ) : null}
                    {item.leadId ? (
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/admissions/leads/${item.leadId}#lead-calls`}>Log Call</Link>
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </AdmissionsDataTable>
      )}

      <AdmissionsModal
        open={filtersOpen}
        onClose={closeFilters}
        title="Filter My Work"
        description="Advanced filters apply only when you confirm."
        size="md"
        className="sm:max-w-[520px]"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDraft({ ...EMPTY_ADVANCED })}
              >
                Reset
              </Button>
              {hasAdvancedFilters ? (
                <Button type="button" size="sm" variant="ghost" onClick={clearAllApplied}>
                  Clear All
                </Button>
              ) : null}
            </div>
            <Button type="button" size="sm" onClick={applyFilters}>
              Apply Filters
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <AdmissionsField id="work-activityType" label="Activity Type">
            <select
              id="work-activityType"
              className={admissionsControlClassName}
              value={draft.activityType}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  activityType: event.target.value as AdvancedDraft["activityType"],
                }))
              }
            >
              <option value="ALL">All</option>
              <option value="FOLLOW_UP">Follow-ups</option>
              <option value="TASK">Tasks</option>
            </select>
          </AdmissionsField>

          <AdmissionsField id="work-followUpType" label="Follow-up Type">
            <select
              id="work-followUpType"
              className={admissionsControlClassName}
              value={draft.followUpType}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, followUpType: event.target.value }))
              }
            >
              <option value="">All</option>
              {ADMISSION_LEAD_FOLLOWUP_TYPES.map((type) => (
                <option key={type} value={type}>
                  {ADMISSION_LEAD_FOLLOWUP_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </AdmissionsField>

          <AdmissionsField id="work-date" label="Date">
            <Input
              id="work-date"
              type="date"
              value={draft.date}
              onChange={(event) => setDraft((prev) => ({ ...prev, date: event.target.value }))}
            />
          </AdmissionsField>

          <AdmissionsField id="work-programmeId" label="Programme">
            <select
              id="work-programmeId"
              className={admissionsControlClassName}
              value={draft.programmeId}
              onChange={(event) =>
                setDraft((prev) => ({ ...prev, programmeId: event.target.value }))
              }
            >
              <option value="">All</option>
              {programmes.map((programme) => (
                <option key={programme.id} value={programme.id}>
                  {programme.code} — {programme.name}
                </option>
              ))}
            </select>
          </AdmissionsField>

          {showTeamCounsellor ? (
            <AdmissionsField id="work-counsellorId" label="Counsellor" className="sm:col-span-2">
              <select
                id="work-counsellorId"
                className={admissionsControlClassName}
                value={draft.counsellorId}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, counsellorId: event.target.value }))
                }
              >
                <option value="">All</option>
                {staffOptions.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.full_name}
                  </option>
                ))}
              </select>
            </AdmissionsField>
          ) : null}
        </div>
      </AdmissionsModal>
      </>
      )}
    </div>
  );
}
