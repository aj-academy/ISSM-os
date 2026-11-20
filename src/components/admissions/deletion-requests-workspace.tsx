"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Inbox } from "lucide-react";
import { DataTablePagination } from "@/components/data-table";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  DataProtectionEmptyState,
  DataProtectionField,
  DataProtectionSummaryStrip,
  DataProtectionToolbar,
  dataProtectionFieldClass,
} from "@/components/super-admin/data-protection/ui";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  deletionRequestCodeLabel,
  deletionRequestStatusLabel,
  type DeletedLeadDateGroup,
  type DeletedLeadDateGroupList,
  type DeletionRequestList,
  type DeletionRequestListItem,
  type StaffDeletedLeadForRequest,
  type StaffDeletedLeadList,
} from "@/lib/data-protection/deletion-requests";
import {
  cancelDeletionRequestAction,
  createDeletionRequestAction,
  createDeletionRequestBatchAction,
  listDeletedLeadsForDateGroupAction,
} from "@/server/actions/data-protection-deletion-requests";

function formatArchivedDateLabel(isoDate: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function ineligibleReason(row: StaffDeletedLeadForRequest) {
  if (row.pendingRequestReference) return `Pending: ${row.pendingRequestReference}`;
  if (row.eligibility !== "ELIGIBLE") {
    // Soft staff-safe labels only — never surface confidential hold reasons.
    if (row.eligibility === "LEGAL_HOLD_ACTIVE") return "LEGAL HOLD ACTIVE";
    if (row.eligibility === "RETENTION_BLOCKED") return "DELETION BLOCKED";
    if (row.eligibility === "LEAD_RESTORED") return "DELETION BLOCKED";
    if (row.eligibility === "ARCHIVE_MISSING") return "DELETION BLOCKED";
    if (row.eligibility === "NOT_FOUND") return "REVIEW REQUIRED";
    return "REVIEW REQUIRED";
  }
  return "Not eligible";
}

function DeletedLeadRowsTable({
  rows,
  selectedSet,
  onToggleLead,
  onOpenRequestForm,
}: {
  rows: StaffDeletedLeadForRequest[];
  selectedSet: Set<string>;
  onToggleLead: (leadId: string, selectable: boolean) => void;
  onOpenRequestForm: (lead: StaffDeletedLeadForRequest) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead>
          <tr className="border-b border-[var(--issm-line)] text-xs uppercase tracking-wide text-muted-foreground">
            <th className="px-2 py-2 font-semibold">Select</th>
            <th className="px-2 py-2 font-semibold">Lead</th>
            <th className="px-2 py-2 font-semibold">Archived</th>
            <th className="px-2 py-2 font-semibold">By</th>
            <th className="px-2 py-2 font-semibold">Reason</th>
            <th className="px-2 py-2 font-semibold">Status</th>
            <th className="px-2 py-2 font-semibold">Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const selectable = row.selectable === true;
            return (
              <tr
                key={row.leadId}
                className="border-b border-[var(--issm-line)]/70 last:border-b-0"
              >
                <td className="px-2 py-2.5">
                  <input
                    type="checkbox"
                    checked={selectedSet.has(row.leadId)}
                    disabled={!selectable}
                    title={selectable ? "Select lead" : ineligibleReason(row)}
                    aria-label={`Select ${row.displayName}`}
                    onChange={() => onToggleLead(row.leadId, selectable)}
                  />
                </td>
                <td className="px-2 py-2.5">
                  <div className="font-semibold">{row.displayName}</div>
                  <div className="font-mono text-xs text-muted-foreground">{row.leadNumber}</div>
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">
                  {formatAdmissionDateTime(row.deletedAt)}
                </td>
                <td className="px-2 py-2.5 text-xs">{row.deletedByName ?? "—"}</td>
                <td className="max-w-[12rem] truncate px-2 py-2.5 text-xs">
                  {row.deletionReason ?? "—"}
                </td>
                <td className="px-2 py-2.5 text-xs">
                  {row.pendingRequestReference
                    ? `Pending ${row.pendingRequestReference}`
                    : row.reviewStatus
                      ? deletionRequestStatusLabel(row.reviewStatus)
                      : "Not requested"}
                  {row.batchReference ? (
                    <div className="font-mono text-[10px] text-muted-foreground">
                      {row.batchReference}
                    </div>
                  ) : null}
                </td>
                <td className="px-2 py-2.5">
                  {selectable ? (
                    <Button
                      type="button"
                      size="compact"
                      variant="outline"
                      onClick={() => onOpenRequestForm(row)}
                    >
                      Request review
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">{ineligibleReason(row)}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AdmissionsDeletionRequestsWorkspace({
  dateGroups,
  flatLeads = null,
  myRequests,
  loadError,
  groupsPage,
  groupsPageSize,
  requestsPage,
  requestsPageSize,
}: {
  dateGroups: DeletedLeadDateGroupList;
  flatLeads?: StaffDeletedLeadList | null;
  myRequests: DeletionRequestList;
  loadError?: string;
  groupsPage: number;
  groupsPageSize: number;
  requestsPage: number;
  requestsPageSize: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [groupRows, setGroupRows] = useState<Record<string, StaffDeletedLeadForRequest[]>>({});
  const [groupLoading, setGroupLoading] = useState<string | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [selectedLead, setSelectedLead] = useState<StaffDeletedLeadForRequest | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [clientRequestId, setClientRequestId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const { ask, report } = useGuardedMutation();

  const q = searchParams.get("q") ?? "";
  const flatLeadFallbackOk = flatLeads?.code === "OK";
  const useFlatLeadList = dateGroups.code === "UNAVAILABLE" && flatLeadFallbackOk;
  const leadsListTotal = useFlatLeadList ? (flatLeads?.total ?? 0) : dateGroups.total;
  const groupsTotalPages = Math.max(1, Math.ceil(leadsListTotal / groupsPageSize));
  const requestTotalPages = Math.max(1, Math.ceil(myRequests.total / requestsPageSize));
  const dateGroupsOnlyUnavailable =
    dateGroups.code === "UNAVAILABLE" &&
    myRequests.code !== "UNAVAILABLE" &&
    flatLeadFallbackOk;
  const workflowFullyUnavailable =
    myRequests.code === "UNAVAILABLE" ||
    (dateGroups.code === "UNAVAILABLE" && !flatLeadFallbackOk);
  const leadsSectionUnavailable =
    dateGroups.code === "UNAVAILABLE" && !flatLeadFallbackOk;

  const selectedSet = useMemo(() => new Set(selectedLeadIds), [selectedLeadIds]);
  const selectedCount = selectedLeadIds.length;

  function loadGroupRows(archivedDate: string) {
    if (groupRows[archivedDate] || groupLoading === archivedDate) return;
    setGroupLoading(archivedDate);
    void listDeletedLeadsForDateGroupAction({
      archivedDate,
      search: q || undefined,
      limit: 100,
      offset: 0,
    }).then((result) => {
      setGroupLoading((current) => (current === archivedDate ? null : current));
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setGroupRows((prev) => ({ ...prev, [archivedDate]: result.leads.items }));
    });
  }

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`);
    });
  }

  function toggleGroup(group: DeletedLeadDateGroup) {
    setExpandedDate((current) => {
      const next = current === group.archivedDate ? null : group.archivedDate;
      if (next) loadGroupRows(next);
      return next;
    });
  }

  function openRequestForm(lead: StaffDeletedLeadForRequest) {
    setSelectedLead(lead);
    setBulkOpen(false);
    setReason("");
    setMessage(null);
    setError(null);
    setClientRequestId(crypto.randomUUID());
  }

  function openBulkForm() {
    if (selectedCount === 0) return;
    setSelectedLead(null);
    setBulkOpen(true);
    setReason("");
    setMessage(null);
    setError(null);
    setClientRequestId(crypto.randomUUID());
  }

  function toggleLead(leadId: string, selectable: boolean) {
    if (!selectable) return;
    setSelectedLeadIds((current) =>
      current.includes(leadId) ? current.filter((id) => id !== leadId) : [...current, leadId],
    );
  }

  function selectAllEligibleInGroup(rows: StaffDeletedLeadForRequest[]) {
    const eligible = rows.filter((row) => row.selectable).map((row) => row.leadId);
    setSelectedLeadIds((current) => {
      const next = new Set(current);
      const allSelected = eligible.every((id) => next.has(id));
      if (allSelected) {
        for (const id of eligible) next.delete(id);
      } else {
        for (const id of eligible) next.add(id);
      }
      return [...next];
    });
  }

  async function submitSingleRequest() {
    if (!selectedLead || acting) return;
    if (reason.trim().length < 10) {
      setError("Provide a meaningful review reason (at least 10 characters).");
      return;
    }
    const accepted = await ask("SAVE", {
      title: "Submit this deletion request?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    setActing(true);
    setError(null);
    setMessage(null);
    const result = await createDeletionRequestAction({
      leadId: selectedLead.leadId,
      reason,
      clientRequestId,
    });
    setActing(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    const notice =
      result.result.code === "DUPLICATE_PENDING"
        ? `A pending request already exists: ${result.result.requestReference}`
        : `Request submitted: ${result.result.requestReference}`;
    setMessage(notice);
    report(
      { ok: true, message: notice },
      { partial: result.result.code === "DUPLICATE_PENDING", success: "Deletion request submitted." },
    );
    setSelectedLead(null);
    setGroupRows({});
    startTransition(() => router.refresh());
  }

  async function submitBulkRequest() {
    if (acting || selectedLeadIds.length === 0) return;
    if (reason.trim().length < 10) {
      setError("Provide a meaningful review reason (at least 10 characters).");
      return;
    }
    const accepted = await ask("BULK_DELETE", {
      title: "Submit these deletion requests?",
      message: "Are you sure you want to delete these selected records?",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!accepted) return;
    setActing(true);
    setError(null);
    setMessage(null);
    const result = await createDeletionRequestBatchAction({
      leadIds: selectedLeadIds,
      reason,
      clientRequestId,
    });
    setActing(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    const notice = result.result.batchReference
      ? `Batch submitted: ${result.result.batchReference} (${result.result.createdCount} created)`
      : `Submitted ${result.result.createdCount} review request(s).`;
    setMessage(notice);
    report({ ok: true, message: notice }, { success: "Deletion requests submitted." });
    setBulkOpen(false);
    setSelectedLeadIds([]);
    setGroupRows({});
    startTransition(() => router.refresh());
  }

  async function cancelOwn(row: DeletionRequestListItem) {
    if (!row.isOwn || row.status !== "PENDING" || acting) return;
    const accepted = await ask("DELETE", {
      title: "Cancel this deletion request?",
      message: "Are you sure you want to delete this record?",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!accepted) return;
    setActing(true);
    setError(null);
    const result = await cancelDeletionRequestAction({
      requestId: row.id,
      clientRequestId: crypto.randomUUID(),
    });
    setActing(false);
    if (!result.ok) {
      setError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    const notice = `Cancelled ${result.result.requestReference}`;
    setMessage(notice);
    report({ ok: true, message: notice }, { success: "Deletion request cancelled." });
    setGroupRows({});
    startTransition(() => router.refresh());
  }

  const flatLeadRows = useMemo(
    () => (useFlatLeadList ? (flatLeads?.items ?? []) : []),
    [flatLeads?.items, useFlatLeadList],
  );

  const previewNames = useMemo(() => {
    const allRows = useFlatLeadList ? flatLeadRows : Object.values(groupRows).flat();
    return selectedLeadIds
      .map((id) => allRows.find((row) => row.leadId === id))
      .filter((row): row is StaffDeletedLeadForRequest => Boolean(row));
  }, [flatLeadRows, groupRows, selectedLeadIds, useFlatLeadList]);

  return (
    <div className="space-y-6 pb-24">
      {loadError ? (
        <p className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {loadError}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {message}
        </p>
      ) : null}
      {workflowFullyUnavailable ? (
        <p className="rounded-[10px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Deletion request workflow is not available until the database migration is applied.
        </p>
      ) : null}
      {dateGroupsOnlyUnavailable ? (
        <p className="rounded-[10px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Date grouping is unavailable until the batch migration is applied. You can still submit
          and cancel requests from the list below.
        </p>
      ) : null}

      <DataProtectionSummaryStrip
        ariaLabel="Your deletion request summary"
        items={[
          { label: "Pending", value: myRequests.summary.pending },
          { label: "Approved", value: myRequests.summary.approved },
          { label: "Rejected", value: myRequests.summary.rejected },
          { label: "Cancelled", value: myRequests.summary.cancelled },
        ]}
      />

      <section className="space-y-3">
        <div>
          <h2 className="m-0 text-base font-semibold text-[var(--issm-ink)]">
            {useFlatLeadList ? "Soft-deleted leads" : "Archived leads by date"}
          </h2>
          <p className="m-0 mt-1 text-sm text-muted-foreground">
            {useFlatLeadList
              ? "These are soft-deleted Admissions leads with archive records. Select eligible leads and submit review requests. This does not permanently delete leads."
              : "Expand a date, select eligible soft-deleted leads, and submit one common review request. This does not permanently delete leads."}
          </p>
        </div>

        <DataProtectionToolbar>
          <DataProtectionField id="adm-dr-search" label="Search" className="sm:min-w-[14rem]">
            <input
              id="adm-dr-search"
              defaultValue={q}
              placeholder="Lead, request, or batch reference"
              className={dataProtectionFieldClass}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  setGroupRows({});
                  updateParams({
                    q: (event.target as HTMLInputElement).value.trim(),
                    gpage: "1",
                  });
                }
              }}
              onBlur={(event) => {
                setGroupRows({});
                updateParams({ q: event.target.value.trim(), gpage: "1" });
              }}
            />
          </DataProtectionField>
        </DataProtectionToolbar>

        {leadsSectionUnavailable ? (
          <p className="text-sm text-muted-foreground">
            Soft-deleted lead selection is unavailable until the database migration is applied.
          </p>
        ) : useFlatLeadList ? (
          flatLeadRows.length === 0 ? (
            <DataProtectionEmptyState
              icon={<Inbox className="h-8 w-8" strokeWidth={1.5} />}
              title="No soft-deleted leads"
              description="When a lead is archived from Lead Command Desk, authorized staff can request a deletion review here."
            />
          ) : (
            <div className="overflow-hidden rounded-[12px] border border-[var(--issm-line)] bg-white px-3 py-3">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  disabled={flatLeadRows.filter((row) => row.selectable).length === 0}
                  onClick={() => selectAllEligibleInGroup(flatLeadRows)}
                >
                  {flatLeadRows.filter((row) => row.selectable && selectedSet.has(row.leadId))
                    .length === flatLeadRows.filter((row) => row.selectable).length &&
                  flatLeadRows.some((row) => row.selectable)
                    ? "Clear selection"
                    : "Select all eligible"}
                </Button>
              </div>
              <DeletedLeadRowsTable
                rows={flatLeadRows}
                selectedSet={selectedSet}
                onToggleLead={toggleLead}
                onOpenRequestForm={openRequestForm}
              />
            </div>
          )
        ) : dateGroups.items.length === 0 ? (
          <DataProtectionEmptyState
            icon={<Inbox className="h-8 w-8" strokeWidth={1.5} />}
            title="No soft-deleted leads"
            description="When a lead is archived from Lead Command Desk, authorized staff can request a deletion review here."
          />
        ) : (
          <div className="space-y-2">
            {dateGroups.items.map((group) => {
              const open = expandedDate === group.archivedDate;
              const rows = groupRows[group.archivedDate] ?? [];
              const eligibleRows = rows.filter((row) => row.selectable);
              const selectedInGroup = eligibleRows.filter((row) => selectedSet.has(row.leadId)).length;
              const allEligibleSelected =
                eligibleRows.length > 0 && selectedInGroup === eligibleRows.length;
              return (
                <div
                  key={group.archivedDate}
                  className="overflow-hidden rounded-[12px] border border-[var(--issm-line)] bg-white"
                >
                  <button
                    type="button"
                    className="flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-[var(--issm-bg)]/50"
                    aria-expanded={open}
                    onClick={() => toggleGroup(group)}
                  >
                    <ChevronDown
                      className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                        open ? "rotate-0" : "-rotate-90"
                      }`}
                      aria-hidden
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[var(--issm-ink)]">
                        {formatArchivedDateLabel(group.archivedDate)}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>{group.archivedTotal} archived</span>
                        <span>{group.awaitingRequest} awaiting request</span>
                        <span>{group.pendingReview} pending</span>
                        <span>{group.approved} approved</span>
                        <span>{group.rejected} rejected</span>
                      </div>
                    </div>
                  </button>

                  {open ? (
                    <div className="border-t border-[var(--issm-line)] px-3 py-3">
                      <div className="mb-3 flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="compact"
                          variant="outline"
                          disabled={eligibleRows.length === 0 || groupLoading === group.archivedDate}
                          onClick={() => selectAllEligibleInGroup(rows)}
                        >
                          {allEligibleSelected ? "Clear group selection" : "Select all eligible"}
                        </Button>
                        <span className="text-xs text-muted-foreground">
                          {selectedInGroup} selected in this date
                        </span>
                      </div>

                      {groupLoading === group.archivedDate ? (
                        <p className="text-sm text-muted-foreground">Loading archived leads…</p>
                      ) : rows.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No leads in this date group.</p>
                      ) : (
                        <DeletedLeadRowsTable
                          rows={rows}
                          selectedSet={selectedSet}
                          onToggleLead={toggleLead}
                          onOpenRequestForm={openRequestForm}
                        />
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {!leadsSectionUnavailable ? (
          <DataTablePagination
            page={groupsPage}
            totalPages={groupsTotalPages}
            total={leadsListTotal}
            pageSize={groupsPageSize}
            pending={pending}
            onPageChange={(nextPage) => updateParams({ gpage: String(nextPage) })}
          />
        ) : null}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="m-0 text-base font-semibold text-[var(--issm-ink)]">Request history</h2>
          <p className="m-0 mt-1 text-sm text-muted-foreground">
            Your institution-visible deletion review requests. You can cancel your own pending
            requests.
          </p>
        </div>

        {myRequests.code === "UNAVAILABLE" ? null : myRequests.items.length === 0 ? (
          <DataProtectionEmptyState
            title="No requests yet"
            description="Submitted deletion review requests will appear here with their current status."
          />
        ) : (
          <div className="overflow-hidden rounded-[12px] border border-[var(--issm-line)] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2.5 font-semibold">Request</th>
                    <th className="px-3 py-2.5 font-semibold">Lead</th>
                    <th className="px-3 py-2.5 font-semibold">Requested</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {myRequests.items.map((row) => (
                    <tr key={row.id} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold">
                        {row.requestReference}
                      </td>
                      <td className="px-3 py-2.5">
                        <div>{row.displayName}</div>
                        <div className="font-mono text-xs text-muted-foreground">{row.leadNumber}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {formatAdmissionDateTime(row.requestedAt)}
                      </td>
                      <td className="px-3 py-2.5 font-medium">
                        {deletionRequestStatusLabel(row.status)}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.isOwn && row.status === "PENDING" ? (
                          <Button
                            type="button"
                            size="compact"
                            variant="outline"
                            disabled={acting}
                            onClick={() => void cancelOwn(row)}
                          >
                            Cancel
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DataTablePagination
          page={requestsPage}
          totalPages={requestTotalPages}
          total={myRequests.total}
          pageSize={requestsPageSize}
          pending={pending}
          onPageChange={(nextPage) => updateParams({ rpage: String(nextPage) })}
        />
      </section>

      {selectedCount > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--issm-line)] bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-medium">{selectedCount} selected</div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="compact"
                variant="outline"
                onClick={() => setSelectedLeadIds([])}
              >
                Clear selection
              </Button>
              <Button type="button" size="compact" onClick={openBulkForm}>
                Request review ({selectedCount})
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {selectedLead ? (
        <AcademicDialog
          title="Request deletion review"
          description="Global Super Admin will review this request. Approval does not permanently delete the lead."
          size="md"
          onClose={() => setSelectedLead(null)}
          footer={
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button type="button" size="compact" variant="outline" onClick={() => setSelectedLead(null)}>
                Close
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={acting || reason.trim().length < 10}
                onClick={() => void submitSingleRequest()}
              >
                Submit request
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <div>
              <div className="font-semibold">{selectedLead.displayName}</div>
              <div className="font-mono text-xs text-muted-foreground">{selectedLead.leadNumber}</div>
            </div>
            <p className="m-0 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              This request does not permanently delete the record. Permanent deletion is not available.
            </p>
            <DataProtectionField id="adm-dr-reason" label="Review reason">
              <textarea
                id="adm-dr-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={4}
                className={`${dataProtectionFieldClass} h-auto min-h-[5rem] py-2`}
                placeholder="Explain why this soft-deleted lead should be reviewed (min. 10 characters)"
              />
            </DataProtectionField>
          </div>
        </AcademicDialog>
      ) : null}

      {bulkOpen ? (
        <AcademicDialog
          title="Submit deletion review"
          description={`${selectedCount} archived lead${selectedCount === 1 ? "" : "s"} selected. One common reason will be used for the batch.`}
          size="md"
          onClose={() => setBulkOpen(false)}
          footer={
            <div className="flex w-full flex-wrap justify-end gap-2">
              <Button type="button" size="compact" variant="outline" onClick={() => setBulkOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={acting || reason.trim().length < 10}
                onClick={() => void submitBulkRequest()}
              >
                Submit {selectedCount} for review
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <ul className="m-0 list-disc space-y-1 pl-5">
              {previewNames.slice(0, 3).map((row) => (
                <li key={row.leadId}>
                  {row.displayName}{" "}
                  <span className="font-mono text-xs text-muted-foreground">{row.leadNumber}</span>
                </li>
              ))}
            </ul>
            {selectedCount > 3 ? (
              <p className="m-0 text-xs text-muted-foreground">+{selectedCount - 3} more</p>
            ) : null}
            <p className="m-0 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              This does not permanently delete records. Permanent deletion is not available.
            </p>
            <DataProtectionField id="adm-dr-bulk-reason" label="Common review reason">
              <textarea
                id="adm-dr-bulk-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={4}
                className={`${dataProtectionFieldClass} h-auto min-h-[5rem] py-2`}
                placeholder="Explain why these soft-deleted leads should be reviewed (min. 10 characters)"
              />
            </DataProtectionField>
            {message?.startsWith("Batch submitted") ? (
              <p className="text-xs text-muted-foreground">{deletionRequestCodeLabel("CREATED")}</p>
            ) : null}
          </div>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
