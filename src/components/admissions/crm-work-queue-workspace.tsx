"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsStatusBadge,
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
import type { AdmissionWorkQueueItem } from "@/types/admissions";

type StaffOption = { id: string; full_name: string; email: string };

const BASE = "/admissions/work";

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

export function AdmissionsCrmWorkQueueWorkspace({
  items,
  awaitingFirstContact = { items: [], slaMinutes: null },
  counts,
  filters,
  staffOptions,
  canManageLeadOps,
  configured,
  loadError,
  roleLabel,
}: {
  items: AdmissionWorkQueueItem[];
  awaitingFirstContact?: {
    items: AdmissionAwaitingFirstContactLead[];
    slaMinutes: number | null;
  };
  counts: { TODAY: number; OVERDUE: number; UPCOMING: number; COMPLETED: number };
  filters: {
    scope: "MY" | "TEAM";
    bucket: "TODAY" | "OVERDUE" | "UPCOMING" | "COMPLETED";
    counsellorId: string;
    programmeId: string;
    activityType: "FOLLOW_UP" | "TASK" | "ALL";
    followUpType?: string;
  };
  staffOptions: StaffOption[];
  institutionId?: string;
  canManageLeadOps: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
}) {
  const router = useRouter();

  const [, followupQuickAction, followupQuickPending] = useActionState(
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

  const [, taskQuickAction, taskQuickPending] = useActionState(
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

  function hrefFor(next: Partial<typeof filters>) {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    params.set("scope", merged.scope);
    params.set("bucket", merged.bucket);
    if (merged.counsellorId) params.set("counsellorId", merged.counsellorId);
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.activityType && merged.activityType !== "ALL") {
      params.set("activityType", merged.activityType);
    }
    if (merged.followUpType) params.set("followUpType", merged.followUpType);
    return `${BASE}?${params.toString()}`;
  }

  const visibleItems =
    filters.followUpType && filters.followUpType !== "ALL"
      ? items.filter(
          (item) =>
            item.activityType === "FOLLOW_UP" && item.followUpType === filters.followUpType,
        )
      : items;

  const callFilterActive = filters.followUpType === "CALL";
  const filteredListCount = visibleItems.length;

  const buckets = [
    {
      key: "TODAY" as const,
      label: callFilterActive ? "Today (all types)" : "Today",
      count: counts.TODAY,
    },
    {
      key: "OVERDUE" as const,
      label: callFilterActive ? "Overdue (all types)" : "Overdue",
      count: counts.OVERDUE,
    },
    {
      key: "UPCOMING" as const,
      label: callFilterActive ? "Upcoming (all types)" : "Upcoming",
      count: counts.UPCOMING,
    },
    {
      key: "COMPLETED" as const,
      label: callFilterActive ? "Completed (all types)" : "Completed",
      count: counts.COMPLETED,
    },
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
  const emptyCopy = bucketEmptyCopy[filters.bucket];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-xs text-[var(--issm-muted)]">
          Daily workspace · {roleLabel} · {filters.scope === "MY" ? "My Work" : "Team Work"}
        </p>
        {canManageLeadOps ? (
          <div className="flex gap-2">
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
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect Supabase before using the work queue."
        />
      ) : null}
      {loadError ? (
        <AdmissionsEmptyState title="Unable to load work queue" description={loadError} />
      ) : null}

      {callFilterActive ? (
        <div
          className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs text-[var(--issm-muted)]"
          role="status"
        >
          Showing <strong className="text-[var(--issm-ink)]">CALL</strong> follow-ups in the list
          ({filteredListCount} in this bucket). Bucket totals remain for all follow-up types until
          type-scoped server counts are available.
        </div>
      ) : null}
      {filters.activityType === "TASK" ? (
        <div
          className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs text-[var(--issm-muted)]"
          role="status"
        >
          Task filter on. Dashboard <strong className="text-[var(--issm-ink)]">Open Tasks</strong>{" "}
          counts all open/in-progress tasks; this list shows the selected due-date bucket.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Link
          href="/admissions/leads?status=NEW"
          className="rounded-lg border border-[var(--issm-line)] border-l-4 border-l-[var(--issm-amber)] bg-white px-3 py-2 no-underline"
        >
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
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
                ? "rounded-lg border border-[var(--issm-brand)]/40 border-l-4 border-l-[var(--issm-brand)] bg-[var(--issm-brand-soft)] px-3 py-2 no-underline"
                : "rounded-lg border border-[var(--issm-line)] border-l-4 border-l-[var(--issm-navy)] bg-white px-3 py-2 no-underline"
            }
          >
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              {bucket.key === "TODAY" && !callFilterActive ? "Due Today" : bucket.label}
            </p>
            <p className="m-0 mt-1 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
              {bucket.count}
            </p>
          </Link>
        ))}
      </div>

      <AdmissionsFilterBar className="items-center">
        <div className="flex flex-wrap gap-2">
          {buckets.map((bucket) => (
            <Button
              key={bucket.key}
              asChild
              size="sm"
              variant={filters.bucket === bucket.key ? "default" : "outline"}
            >
              <Link href={hrefFor({ bucket: bucket.key })}>
                {bucket.label} ({bucket.count})
              </Link>
            </Button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label htmlFor="activityType" className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Activity
            </label>
            <select
              id="activityType"
              className="h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
              defaultValue={filters.activityType}
              onChange={(event) =>
                router.push(
                  hrefFor({ activityType: event.target.value as "FOLLOW_UP" | "TASK" | "ALL" }),
                )
              }
            >
              <option value="ALL">All</option>
              <option value="FOLLOW_UP">Follow-ups</option>
              <option value="TASK">Tasks</option>
            </select>
          </div>
          {canManageLeadOps && filters.scope === "TEAM" ? (
            <div className="space-y-1">
              <label htmlFor="counsellorId" className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Counsellor
              </label>
              <select
                id="counsellorId"
                className="h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                defaultValue={filters.counsellorId}
                onChange={(event) => router.push(hrefFor({ counsellorId: event.target.value }))}
              >
                <option value="">All</option>
                {staffOptions.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.full_name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </AdmissionsFilterBar>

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
              <li key={lead.id} className="flex list-none flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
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
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/leads">Open Leads</Link>
            </Button>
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
                      <form action={followupQuickAction}>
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
                      <form action={taskQuickAction}>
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
    </div>
  );
}
