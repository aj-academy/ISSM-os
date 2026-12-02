"use client";

import Link from "next/link";
import { useCallback, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import {
  AdmissionsEmptyState,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { listDeletedLeadsMonitorAction } from "@/server/actions/admissions-deleted-leads";
import type { AdmissionLeadDeletionEvent } from "@/types/admissions";

type Props = {
  initialItems: AdmissionLeadDeletionEvent[];
  initialHasMore: boolean;
  deletedToday: number;
  deletedThisMonth: number;
  currentlyDeletedLeads?: number;
  restoredEventsThisMonth?: number;
  loadError?: string;
  bulkOperationId?: string | null;
  initialDeletedBy?: string | null;
  initialAssignedTo?: string | null;
  initialSource?: string | null;
  initialReason?: string | null;
  initialDeletedFrom?: string | null;
  initialDeletedTo?: string | null;
};

function recoveryTone(status: string): "neutral" | "success" | "warning" {
  if (status === "RESTORED") return "success";
  return "warning";
}

function csvEscape(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function DeletedLeadsMonitorWorkspace({
  initialItems,
  initialHasMore,
  deletedToday,
  deletedThisMonth,
  currentlyDeletedLeads = 0,
  restoredEventsThisMonth = 0,
  loadError,
  bulkOperationId,
  initialDeletedBy = null,
  initialAssignedTo = null,
  initialSource = null,
  initialReason = null,
  initialDeletedFrom = null,
  initialDeletedTo = null,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [items, setItems] = useState(initialItems);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [recoveryStatus, setRecoveryStatus] = useState(
    (searchParams.get("status") as "ALL" | "DELETED" | "RESTORED") || "ALL",
  );
  const [deletedBy, setDeletedBy] = useState(initialDeletedBy ?? "");
  const [assignedTo, setAssignedTo] = useState(initialAssignedTo ?? "");
  const [source, setSource] = useState(initialSource ?? "");
  const [reason, setReason] = useState(initialReason ?? "");
  const [deletedFrom, setDeletedFrom] = useState(initialDeletedFrom ?? "");
  const [deletedTo, setDeletedTo] = useState(initialDeletedTo ?? "");
  const [pending, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);

  const applyFilters = useCallback(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (recoveryStatus !== "ALL") params.set("status", recoveryStatus);
    if (bulkOperationId) params.set("bulk", bulkOperationId);
    if (deletedBy.trim()) params.set("deletedBy", deletedBy.trim());
    if (assignedTo.trim()) params.set("assignedTo", assignedTo.trim());
    if (source.trim()) params.set("source", source.trim());
    if (reason.trim()) params.set("reason", reason.trim());
    if (deletedFrom.trim()) params.set("from", deletedFrom.trim());
    if (deletedTo.trim()) params.set("to", deletedTo.trim());
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
    router.refresh();
  }, [
    assignedTo,
    bulkOperationId,
    deletedBy,
    deletedFrom,
    deletedTo,
    pathname,
    reason,
    recoveryStatus,
    router,
    search,
    source,
  ]);

  const loadMore = useCallback(() => {
    const last = items[items.length - 1];
    if (!last) return;
    startTransition(async () => {
      setActionError(null);
      const result = await listDeletedLeadsMonitorAction({
        search: search.trim() || null,
        recoveryStatus,
        bulkOperationId: bulkOperationId ?? null,
        deletedBy: deletedBy.trim() || null,
        assignedTo: assignedTo.trim() || null,
        source: source.trim() || null,
        reason: reason.trim() || null,
        deletedFrom: deletedFrom.trim() || null,
        deletedTo: deletedTo.trim() || null,
        cursorDeletedAt: last.deleted_at,
        cursorId: last.id,
        limit: 25,
      });
      if (!result.ok) {
        setActionError(result.message);
        return;
      }
      setItems((prev) => [...prev, ...result.data.items]);
      setHasMore(result.data.hasMore);
    });
  }, [
    assignedTo,
    bulkOperationId,
    deletedBy,
    deletedFrom,
    deletedTo,
    items,
    reason,
    recoveryStatus,
    search,
    source,
  ]);

  const exportCsv = useMemo(
    () => () => {
      const header = [
        "Lead number",
        "Display name",
        "Deleted at",
        "Deleted by",
        "Role",
        "Reason",
        "Recovery",
        "Assigned to",
        "Source",
      ];
      const lines = items.map((row) =>
        [
          row.lead_number,
          row.display_name,
          row.deleted_at,
          row.deleted_by_name ?? "",
          row.deleted_by_role ?? "",
          row.deletion_reason ?? "",
          row.recovery_status,
          row.assigned_to_name ?? "",
          row.source ?? "",
        ]
          .map((cell) => csvEscape(String(cell ?? "")))
          .join(","),
      );
      const blob = new Blob([[header.join(","), ...lines].join("\n")], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "deleted-leads.csv";
      anchor.click();
      URL.revokeObjectURL(url);
    },
    [items],
  );

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title="Deleted Leads"
        description="Read-only deletion monitor for Admissions Admin. Restore and purge remain Super Admin–only in Trash & Recovery."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <AdmissionsSectionCard title="Deletion events today">
          <p className="m-0 text-2xl font-semibold text-[var(--issm-navy)]">{deletedToday}</p>
          <p className="mt-1 text-xs text-[var(--issm-muted)]">Historical events (kept after restore)</p>
        </AdmissionsSectionCard>
        <AdmissionsSectionCard title="Deletion events this month">
          <p className="m-0 text-2xl font-semibold text-[var(--issm-navy)]">{deletedThisMonth}</p>
          <p className="mt-1 text-xs text-[var(--issm-muted)]">Historical events (kept after restore)</p>
        </AdmissionsSectionCard>
        <AdmissionsSectionCard title="Currently deleted leads">
          <p className="m-0 text-2xl font-semibold text-[var(--issm-navy)]">{currentlyDeletedLeads}</p>
          <p className="mt-1 text-xs text-[var(--issm-muted)]">Live recovery state</p>
        </AdmissionsSectionCard>
        <AdmissionsSectionCard title="Restored this month">
          <p className="m-0 text-2xl font-semibold text-[var(--issm-navy)]">{restoredEventsThisMonth}</p>
          <p className="mt-1 text-xs text-[var(--issm-muted)]">Restore events</p>
        </AdmissionsSectionCard>
      </div>

      {bulkOperationId ? (
        <p className="text-sm text-[var(--issm-muted)]">
          Filtering bulk operation{" "}
          <span className="font-mono text-xs">{bulkOperationId}</span>
        </p>
      ) : null}

      {loadError ? (
        <p className="text-sm text-red-700" role="alert">
          {loadError}
        </p>
      ) : null}
      {actionError ? (
        <p className="text-sm text-red-700" role="alert">
          {actionError}
        </p>
      ) : null}

      <AdmissionsSectionCard
        title="Deletion history"
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded border border-[var(--issm-line)] px-2 py-1 text-xs font-semibold"
              onClick={exportCsv}
              disabled={items.length === 0}
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              Export CSV
            </button>
          </div>
        }
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <input
            type="search"
            className="rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm sm:col-span-2 lg:col-span-1"
            placeholder="Search lead, assignee, deleter…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <select
            className="rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
            value={recoveryStatus}
            onChange={(event) =>
              setRecoveryStatus(event.target.value as "ALL" | "DELETED" | "RESTORED")
            }
          >
            <option value="ALL">All recovery states</option>
            <option value="DELETED">Deleted</option>
            <option value="RESTORED">Restored</option>
          </select>
          <input
            type="text"
            className="rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
            placeholder="Deleted-by user ID"
            value={deletedBy}
            onChange={(event) => setDeletedBy(event.target.value)}
          />
          <input
            type="text"
            className="rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
            placeholder="Assigned counsellor user ID"
            value={assignedTo}
            onChange={(event) => setAssignedTo(event.target.value)}
          />
          <input
            type="text"
            className="rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
            placeholder="Source / vendor"
            value={source}
            onChange={(event) => setSource(event.target.value)}
          />
          <input
            type="text"
            className="rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
            placeholder="Reason contains…"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <label className="text-xs text-[var(--issm-muted)]">
            From
            <input
              type="date"
              className="mt-1 w-full rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
              value={deletedFrom}
              onChange={(event) => setDeletedFrom(event.target.value)}
            />
          </label>
          <label className="text-xs text-[var(--issm-muted)]">
            To
            <input
              type="date"
              className="mt-1 w-full rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
              value={deletedTo}
              onChange={(event) => setDeletedTo(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="rounded bg-[var(--issm-navy)] px-3 py-1.5 text-xs font-semibold text-white"
            onClick={applyFilters}
          >
            Apply filters
          </button>
        </div>

        {items.length === 0 ? (
          <AdmissionsEmptyState title="No deletion events" description="Adjust filters or date range." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-2 py-2 font-semibold">Lead</th>
                  <th className="px-2 py-2 font-semibold">Deleted</th>
                  <th className="px-2 py-2 font-semibold">By</th>
                  <th className="px-2 py-2 font-semibold">Reason</th>
                  <th className="px-2 py-2 font-semibold">Recovery</th>
                  <th className="px-2 py-2 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                    <td className="px-2 py-2.5">
                      <div className="font-semibold">{row.display_name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{row.lead_number}</div>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2.5 text-xs">
                      {formatAdmissionDateTime(row.deleted_at)}
                    </td>
                    <td className="px-2 py-2.5 text-xs">
                      <div>{row.deleted_by_name ?? "—"}</div>
                      <div className="text-muted-foreground">{row.deleted_by_role ?? ""}</div>
                    </td>
                    <td className="max-w-[14rem] truncate px-2 py-2.5 text-xs">
                      {row.deletion_reason ?? "—"}
                    </td>
                    <td className="px-2 py-2.5">
                      <AdmissionsStatusBadge
                        label={row.recovery_status}
                        tone={recoveryTone(row.recovery_status)}
                      />
                    </td>
                    <td className="px-2 py-2.5 text-xs">
                      <Link
                        href={`/admissions/deleted-leads/${row.lead_id}`}
                        className="font-semibold text-[var(--issm-brand)] no-underline hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasMore ? (
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              className="rounded border border-[var(--issm-line)] px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
              disabled={pending}
              onClick={loadMore}
            >
              {pending ? "Loading…" : "Load more"}
            </button>
          </div>
        ) : null}
      </AdmissionsSectionCard>
    </div>
  );
}