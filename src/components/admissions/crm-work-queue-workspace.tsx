"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsSectionCard,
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
  institutionId,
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
  };
  staffOptions: StaffOption[];
  institutionId: string;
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
    return `${BASE}?${params.toString()}`;
  }

  const buckets = [
    { key: "TODAY" as const, label: "Today", count: counts.TODAY },
    { key: "OVERDUE" as const, label: "Overdue", count: counts.OVERDUE },
    { key: "UPCOMING" as const, label: "Upcoming", count: counts.UPCOMING },
    { key: "COMPLETED" as const, label: "Completed", count: counts.COMPLETED },
  ];

  const isCompletedBucket = filters.bucket === "COMPLETED";

  const bucketEmptyCopy: Record<typeof filters.bucket, { title: string; description: string }> = {
    TODAY: {
      title: "No work due today",
      description: "Nothing scheduled for today. Check Overdue or Upcoming, or open Awaiting first contact.",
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--issm-muted)]">
          CRM work queue · {roleLabel} · {filters.scope === "MY" ? "My Work" : "Team Work"}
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
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>Connect Supabase before using the work queue.</CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load work queue</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <AdmissionsFilterBar>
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
      </AdmissionsFilterBar>

      <AdmissionsSectionCard title="Filters">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label htmlFor="activityType" className="text-xs font-semibold uppercase">
              Activity
            </label>
            <select
              id="activityType"
              className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              defaultValue={filters.activityType}
              onChange={(event) =>
                router.push(
                  hrefFor({ activityType: event.target.value as "FOLLOW_UP" | "TASK" | "ALL" }),
                )
              }
            >
              <option value="ALL">All activity</option>
              <option value="FOLLOW_UP">Follow-ups</option>
              <option value="TASK">Tasks</option>
            </select>
          </div>
          {canManageLeadOps && filters.scope === "TEAM" ? (
            <div className="space-y-1">
              <label htmlFor="counsellorId" className="text-xs font-semibold uppercase">
                Counsellor
              </label>
              <select
                id="counsellorId"
                className="h-10 rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
                defaultValue={filters.counsellorId}
                onChange={(event) => router.push(hrefFor({ counsellorId: event.target.value }))}
              >
                <option value="">All counsellors</option>
                {staffOptions.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.full_name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Awaiting first contact"
        description={
          awaitingFirstContact.items.length > 0
            ? `${awaitingFirstContact.items.length} new lead(s) not yet contacted${
                awaitingFirstContact.slaMinutes
                  ? ` · first-contact SLA ${awaitingFirstContact.slaMinutes} min`
                  : ""
              }`
            : awaitingFirstContact.slaMinutes
              ? `New leads waiting for first contact · SLA ${awaitingFirstContact.slaMinutes} min`
              : "New leads that have not been contacted yet"
        }
      >
        {awaitingFirstContact.items.length === 0 ? (
          <AdmissionsEmptyState
            title="No leads awaiting first contact"
            description="New leads without a logged contact will show up here for quick outreach."
            action={
              <Button asChild size="sm" variant="outline">
                <Link href="/admissions/leads?status=NEW">Browse new leads</Link>
              </Button>
            }
          />
        ) : (
          <ul className="divide-y text-sm">
            {awaitingFirstContact.items.map((lead) => (
              <li key={lead.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="space-y-0.5">
                  <Link
                    href={`/admissions/leads/${lead.id}`}
                    className="font-semibold underline-offset-2 hover:underline"
                  >
                    {lead.leadNumber ? `${lead.leadNumber} · ` : ""}
                    {lead.leadName}
                  </Link>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {lead.source.replaceAll("_", " ")} · received {formatDateTime(lead.receivedAt)}
                    {lead.assignedToUserId ? "" : " · unassigned"}
                  </p>
                </div>
                {lead.slaBreached ? (
                  <AdmissionsStatusBadge label="SLA breached" tone="danger" />
                ) : (
                  <AdmissionsStatusBadge label="New" tone="info" />
                )}
              </li>
            ))}
          </ul>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Work items" description={`${items.length} item(s)`}>
        {items.length === 0 ? (
          <AdmissionsEmptyState title={emptyCopy.title} description={emptyCopy.description} />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Type</th>
                <th className="px-2 py-2 font-semibold">Activity</th>
                <th className="px-2 py-2 font-semibold">Lead</th>
                <th className="px-2 py-2 font-semibold">Owner</th>
                <th className="px-2 py-2 font-semibold">Due</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={`${item.activityType}-${item.id}`} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3">{item.activityType === "FOLLOW_UP" ? "Follow-up" : "Task"}</td>
                  <td className="px-2 py-3 font-semibold">{item.title}</td>
                  <td className="px-2 py-3">
                    {item.leadId ? (
                      <Link href={`/admissions/leads/${item.leadId}`} className="underline">
                        {item.leadNumber ?? item.leadName ?? "Open lead"}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-2 py-3">{item.ownerName ?? "—"}</td>
                  <td className="px-2 py-3">{formatDateTime(item.dueAt)}</td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge label={item.status} tone={toneForItemStatus(item.status)} />
                  </td>
                  <td className="px-2 py-3">
                    {!isCompletedBucket && item.activityType === "FOLLOW_UP" && item.status === "OPEN" ? (
                      <div className="flex flex-wrap gap-2">
                        <form action={followupQuickAction} className="flex items-center gap-1">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="intent" value="complete" />
                          <Button type="submit" size="sm" disabled={followupQuickPending}>
                            Complete
                          </Button>
                        </form>
                        <form action={followupQuickAction} className="flex items-center gap-1">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="institutionId" value={institutionId} />
                          <input type="hidden" name="intent" value="cancel" />
                          <Input name="reason" placeholder="Reason" required className="h-8 w-28" />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={followupQuickPending}
                          >
                            Cancel
                          </Button>
                        </form>
                      </div>
                    ) : null}
                    {!isCompletedBucket &&
                    item.activityType === "TASK" &&
                    (item.status === "OPEN" || item.status === "IN_PROGRESS") ? (
                      <div className="flex flex-wrap gap-2">
                        <form action={taskQuickAction} className="flex items-center gap-1">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="intent" value="complete" />
                          <Button type="submit" size="sm" disabled={taskQuickPending}>
                            Complete
                          </Button>
                        </form>
                        <form action={taskQuickAction} className="flex items-center gap-1">
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="institutionId" value={institutionId} />
                          <input type="hidden" name="intent" value="cancel" />
                          <Button type="submit" size="sm" variant="outline" disabled={taskQuickPending}>
                            Cancel
                          </Button>
                        </form>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}
