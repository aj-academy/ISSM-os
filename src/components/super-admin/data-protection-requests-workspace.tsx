"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Filter, Inbox, ShieldAlert } from "lucide-react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import {
  DataProtectionEmptyState,
  DataProtectionField,
  DataProtectionSummaryStrip,
  DataProtectionToolbar,
  dataProtectionFieldClass,
} from "@/components/super-admin/data-protection/ui";
import { DataTablePagination, DataTableSearch, TableHeaderFilter } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  deletionBatchStatusLabel,
  deletionRequestCodeLabel,
  deletionRequestStatusLabel,
  type DeletionBatchDetail,
  type DeletionBatchList,
  type DeletionBatchListItem,
  type DeletionRequestList,
  type DeletionRequestListItem,
  type DeletionRequestPreview,
} from "@/lib/data-protection/deletion-requests";
import {
  approveDeletionRequestAction,
  decideDeletionRequestBatchAction,
  getDeletionRequestBatchAction,
  previewDeletionRequestAction,
  rejectDeletionRequestAction,
} from "@/server/actions/data-protection-deletion-requests";

type AdvancedDraft = {
  institution: string;
  requester: string;
  from: string;
  to: string;
  recordType: string;
  sort: string;
};

function statusClass(status: DeletionRequestListItem["status"]) {
  if (status === "PENDING") return "text-[var(--issm-navy)]";
  if (status === "APPROVED") return "text-emerald-700";
  if (status === "REJECTED") return "text-destructive";
  return "text-muted-foreground";
}

function countAdvancedFilters(draft: AdvancedDraft) {
  let count = 0;
  if (draft.institution && draft.institution !== "ALL") count += 1;
  if (draft.requester && draft.requester !== "ALL") count += 1;
  if (draft.from) count += 1;
  if (draft.to) count += 1;
  if (draft.recordType && draft.recordType !== "ALL") count += 1;
  if (draft.sort && draft.sort !== "requested_desc") count += 1;
  return count;
}

export function DataProtectionRequestsWorkspace({
  initial,
  batches,
  loadError,
  page,
  pageSize,
}: {
  initial: DeletionRequestList;
  batches: DeletionBatchList;
  loadError?: string;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<DeletionRequestListItem | null>(null);
  const [preview, setPreview] = useState<DeletionRequestPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [decisionReason, setDecisionReason] = useState("");
  const [confirmReference, setConfirmReference] = useState("");
  const [clientRequestId, setClientRequestId] = useState("");
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [batchRow, setBatchRow] = useState<DeletionBatchListItem | null>(null);
  const [batchDetail, setBatchDetail] = useState<DeletionBatchDetail | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);
  const [batchConfirm, setBatchConfirm] = useState("");
  const [batchReason, setBatchReason] = useState("");
  const [batchMessage, setBatchMessage] = useState<string | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  const q = searchParams.get("q") ?? "";
  const institution = searchParams.get("institution") ?? "ALL";
  const requester = searchParams.get("requester") ?? "ALL";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const status = searchParams.get("status") ?? "ALL";
  const recordType = searchParams.get("recordType") ?? "ALL";
  const sort = searchParams.get("sort") ?? "requested_desc";
  const totalPages = Math.max(1, Math.ceil(initial.total / pageSize));
  const requestStatusFilterOptions = [
    { value: "PENDING", label: "Pending" },
    { value: "APPROVED", label: "Approved" },
    { value: "REJECTED", label: "Rejected" },
    { value: "CANCELLED", label: "Cancelled" },
  ];

  const appliedAdvanced: AdvancedDraft = useMemo(
    () => ({ institution, requester, from, to, recordType, sort }),
    [institution, requester, from, to, recordType, sort],
  );
  const [draft, setDraft] = useState<AdvancedDraft>(appliedAdvanced);
  const activeFilterCount = countAdvancedFilters(appliedAdvanced);
  const hasAdvancedFilters = activeFilterCount > 0;
  const hasAnyListFilters = hasAdvancedFilters || Boolean(q.trim()) || status !== "ALL";

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`);
    });
  }

  function openFilters() {
    setDraft(appliedAdvanced);
    setFiltersOpen(true);
  }

  function closeFilters() {
    setFiltersOpen(false);
    setDraft(appliedAdvanced);
  }

  function applyFilters() {
    updateParams({
      institution: draft.institution,
      requester: draft.requester,
      from: draft.from,
      to: draft.to,
      recordType: draft.recordType,
      sort: draft.sort,
    });
    setFiltersOpen(false);
  }

  function resetDraft() {
    setDraft({
      institution: "ALL",
      requester: "ALL",
      from: "",
      to: "",
      recordType: "ALL",
      sort: "requested_desc",
    });
  }

  function clearAllFilters() {
    resetDraft();
    updateParams({
      q: "",
      institution: "ALL",
      requester: "ALL",
      from: "",
      to: "",
      status: "ALL",
      recordType: "ALL",
      sort: "requested_desc",
    });
    setFiltersOpen(false);
  }

  function openRequest(row: DeletionRequestListItem) {
    setSelected(row);
    setPreview(null);
    setPreviewError(null);
    setDecisionReason("");
    setConfirmReference("");
    setActionMessage(null);
    setActionError(null);
    setClientRequestId(crypto.randomUUID());
    setPreviewLoading(true);
    void previewDeletionRequestAction(row.id).then((result) => {
      setPreviewLoading(false);
      if (!result.ok) {
        setPreviewError(result.message);
        return;
      }
      setPreview(result.preview);
    });
  }

  function closeRequest() {
    setSelected(null);
    setPreview(null);
    setActing(false);
  }

  function openBatch(row: DeletionBatchListItem) {
    setBatchRow(row);
    setBatchDetail(null);
    setBatchSelectedIds([]);
    setBatchConfirm("");
    setBatchReason("");
    setBatchMessage(null);
    setBatchError(null);
    setClientRequestId(crypto.randomUUID());
    setBatchLoading(true);
    void getDeletionRequestBatchAction(row.id).then((result) => {
      setBatchLoading(false);
      if (!result.ok) {
        setBatchError(result.message);
        return;
      }
      setBatchDetail(result.detail);
    });
  }

  function closeBatch() {
    setBatchRow(null);
    setBatchDetail(null);
    setBatchSelectedIds([]);
    setActing(false);
  }

  async function reloadBatchDetail(batchId: string) {
    const result = await getDeletionRequestBatchAction(batchId);
    if (result.ok) setBatchDetail(result.detail);
  }

  async function decideBatch(
    decision: "APPROVE" | "REJECT",
    requestIds?: string[],
  ) {
    if (!batchRow || batchReason.trim().length < 10) return;
    if (decision === "REJECT") {
      const accepted = await ask("UPDATE", {
        title: requestIds?.length ? "Reject the selected requests?" : "Reject every eligible request?",
        message: "Are you sure you want to update this information?",
        confirmLabel: "Update",
      });
      if (!accepted) return;
    }
    setActing(true);
    setBatchError(null);
    setBatchMessage(null);
    const result = await decideDeletionRequestBatchAction({
      batchId: batchRow.id,
      decision,
      requestIds,
      decisionReason: batchReason,
      confirmBatchReference: decision === "APPROVE" ? batchConfirm : undefined,
      clientRequestId,
    });
    setActing(false);
    if (!result.ok) {
      setBatchError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    const notice =
      decision === "APPROVE"
        ? `Approved ${result.result.approvedCount}; skipped ${result.result.skippedCount}. Permanent deletion is not available.`
        : `Rejected ${result.result.rejectedCount}; skipped ${result.result.skippedCount}.`;
    setBatchMessage(notice);
    report(
      { ok: true, message: notice },
      { partial: result.result.skippedCount > 0 },
    );
    setBatchSelectedIds([]);
    setClientRequestId(crypto.randomUUID());
    await reloadBatchDetail(batchRow.id);
    startTransition(() => router.refresh());
  }

  async function confirmApprove() {
    if (!selected || !preview?.canApprove) return;
    setActing(true);
    setActionError(null);
    setActionMessage(null);
    const result = await approveDeletionRequestAction({
      requestId: selected.id,
      decisionReason,
      confirmReference,
      clientRequestId,
    });
    setActing(false);
    if (!result.ok) {
      setActionError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    const notice = result.result.idempotent
      ? "This approval was already recorded."
      : "Approval recorded. This does not permanently delete the record.";
    setActionMessage(notice);
    report({ ok: true, message: notice });
    setPreview({
      ...preview,
      status: "APPROVED",
      canApprove: false,
      canReject: false,
      decisionEligible: false,
    });
    startTransition(() => router.refresh());
  }

  async function confirmReject() {
    if (!selected || !preview?.canReject || decisionReason.trim().length < 10) return;
    const accepted = await ask("UPDATE", {
      title: "Reject this deletion request?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
    setActing(true);
    setActionError(null);
    setActionMessage(null);
    const result = await rejectDeletionRequestAction({
      requestId: selected.id,
      decisionReason,
      clientRequestId,
    });
    setActing(false);
    if (!result.ok) {
      setActionError(result.message);
      report({ ok: false, message: result.message });
      return;
    }
    const notice = result.result.idempotent
      ? "This rejection was already recorded."
      : "Request rejected. The lead remains soft-deleted.";
    setActionMessage(notice);
    report({ ok: true, message: notice });
    setPreview({
      ...preview,
      status: "REJECTED",
      canApprove: false,
      canReject: false,
      decisionEligible: false,
    });
    startTransition(() => router.refresh());
  }

  const summary = initial.summary;
  const emptyBecauseFilters = initial.items.length === 0 && hasAnyListFilters;
  const trulyEmpty =
    initial.items.length === 0 && !hasAnyListFilters && summary.total === 0;
  const unavailable = initial.code === "UNAVAILABLE";

  return (
    <div className="space-y-4">
      {loadError ? (
        <p className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {loadError}
        </p>
      ) : null}

      {unavailable ? (
        <p className="rounded-[10px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Deletion request functions are not available in this environment yet. Apply the Phase 2
          database migration before using this screen in production.
        </p>
      ) : null}

      <DataProtectionSummaryStrip
        ariaLabel="Deletion request summary"
        items={[
          { label: "Pending", value: summary.pending },
          { label: "Approved", value: summary.approved },
          { label: "Rejected", value: summary.rejected },
          { label: "Cancelled", value: summary.cancelled },
        ]}
      />

      <p className="text-sm leading-relaxed text-muted-foreground">
        Review deletion requests for soft-deleted Admissions leads. Approval is a governance decision
        only and does not permanently delete any record.
      </p>

      {batches.items.length > 0 ? (
        <section className="space-y-2">
          <h2 className="m-0 text-base font-semibold text-[var(--issm-ink)]">Pending batches</h2>
          <div className="overflow-hidden rounded-[12px] border border-[var(--issm-line)] bg-white">
            <div className="min-w-0 max-w-full overflow-x-auto max-[1024px]:[contain:inline-size]">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2.5 font-semibold">Batch</th>
                    <th className="px-3 py-2.5 font-semibold">Requested by</th>
                    <th className="px-3 py-2.5 font-semibold">Requested</th>
                    <th className="px-3 py-2.5 font-semibold">Items</th>
                    <th className="px-3 py-2.5 font-semibold">Reason</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.items.map((row) => (
                    <tr key={row.id} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-[var(--issm-navy)]">
                        {row.batchReference}
                        <div className="font-sans text-xs font-normal text-muted-foreground">
                          {row.institutionName}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">{row.requesterName}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {formatAdmissionDateTime(row.requestedAt)}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.itemTotal} ({row.pendingTotal} pending)
                      </td>
                      <td className="max-w-[14rem] truncate px-3 py-2.5" title={row.commonReason}>
                        {row.commonReason}
                      </td>
                      <td className="px-3 py-2.5 font-medium">
                        {deletionBatchStatusLabel(row.status)}
                      </td>
                      <td className="px-3 py-2.5">
                        <Button
                          type="button"
                          size="compact"
                          variant="outline"
                          onClick={() => openBatch(row)}
                        >
                          Review batch
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}

      <DataProtectionToolbar>
        <DataTableSearch
          key={`deletion-req-search-${q}-${status}`}
          value={q}
          loading={pending}
          label="Search requests"
          placeholder="Request or lead reference"
          className="sm:min-w-[14rem] sm:flex-[1.4]"
          onChange={(value) => updateParams({ q: value, page: "1" })}
        />
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:pb-0.5">
          <Button
            type="button"
            size="compact"
            variant={hasAdvancedFilters || filtersOpen ? "default" : "outline"}
            onClick={openFilters}
          >
            <Filter className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {hasAdvancedFilters ? `Filters (${activeFilterCount})` : "Filters"}
          </Button>
          {hasAnyListFilters ? (
            <Button type="button" size="compact" variant="ghost" onClick={clearAllFilters}>
              Clear All
            </Button>
          ) : null}
        </div>
      </DataProtectionToolbar>

      {initial.items.length === 0 ? (
        <DataProtectionEmptyState
          icon={
            trulyEmpty ? (
              <Inbox className="h-8 w-8" strokeWidth={1.5} />
            ) : (
              <ShieldAlert className="h-8 w-8" strokeWidth={1.5} />
            )
          }
          title={
            trulyEmpty
              ? "No deletion requests"
              : emptyBecauseFilters
                ? "No matching requests"
                : "No requests in this view"
          }
          description={
            trulyEmpty
              ? "When Admissions staff submit a deletion review for a soft-deleted lead, it will appear here for Global Super Admin decision."
              : emptyBecauseFilters
                ? "Nothing matches the current search or filters. Adjust Filters or clear them to see requests again."
                : "Deletion review requests that match this status will appear here."
          }
          action={
            hasAnyListFilters ? (
              <Button type="button" size="compact" variant="outline" onClick={clearAllFilters}>
                Clear All
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="overflow-hidden rounded-[12px] border border-[var(--issm-line)] bg-white">
          <div className="min-w-0 max-w-full overflow-x-auto max-[1024px]:[contain:inline-size]">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2.5 font-semibold">Request</th>
                  <th className="px-3 py-2.5 font-semibold">Record</th>
                  <th className="px-3 py-2.5 font-semibold">Institution</th>
                  <th className="px-3 py-2.5 font-semibold">Requested by</th>
                  <th className="px-3 py-2.5 font-semibold">Requested</th>
                  <th className="px-3 py-2.5 font-semibold">Reason</th>
                  <th className="px-3 py-2.5 font-semibold">
                    <TableHeaderFilter
                      label="Status"
                      value={status}
                      options={requestStatusFilterOptions}
                      onChange={(value) => updateParams({ status: value, page: "1" })}
                    />
                  </th>
                  <th className="px-3 py-2.5 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {initial.items.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-xs font-semibold text-[var(--issm-navy)]">
                        {row.requestReference}
                      </div>
                      <div className="text-xs text-muted-foreground">{row.displayName}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div>Admissions lead</div>
                      <div className="font-mono text-xs text-muted-foreground">{row.leadNumber}</div>
                    </td>
                    <td className="px-3 py-2.5">{row.institutionName}</td>
                    <td className="px-3 py-2.5">{row.requesterName}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {formatAdmissionDateTime(row.requestedAt)}
                    </td>
                    <td className="max-w-[14rem] truncate px-3 py-2.5" title={row.reasonSummary}>
                      {row.reasonSummary || "—"}
                    </td>
                    <td className={`px-3 py-2.5 font-medium ${statusClass(row.status)}`}>
                      {deletionRequestStatusLabel(row.status)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Button type="button" size="compact" variant="outline" onClick={() => openRequest(row)}>
                        Review
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DataTablePagination
        page={page}
        totalPages={totalPages}
        total={initial.total}
        pending={pending}
        onPageChange={(nextPage) => updateParams({ page: String(nextPage) })}
      />

      {filtersOpen ? (
        <AcademicDialog
          title="Filters"
          description="Advanced filters apply when you confirm. Search and Status stay on the page."
          size="md"
          onClose={closeFilters}
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="compact" variant="outline" onClick={resetDraft}>
                  Reset
                </Button>
                {hasAdvancedFilters || hasAnyListFilters ? (
                  <Button type="button" size="compact" variant="ghost" onClick={clearAllFilters}>
                    Clear All
                  </Button>
                ) : null}
              </div>
              <Button type="button" size="compact" onClick={applyFilters}>
                Apply
              </Button>
            </div>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <DataProtectionField id="dp-req-filter-institution" label="Institution">
              <select
                id="dp-req-filter-institution"
                value={draft.institution}
                onChange={(event) => setDraft((prev) => ({ ...prev, institution: event.target.value }))}
                className={dataProtectionFieldClass}
              >
                <option value="ALL">All institutions</option>
                {initial.institutions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </DataProtectionField>
            <DataProtectionField id="dp-req-filter-requester" label="Requester">
              <select
                id="dp-req-filter-requester"
                value={draft.requester}
                onChange={(event) => setDraft((prev) => ({ ...prev, requester: event.target.value }))}
                className={dataProtectionFieldClass}
              >
                <option value="ALL">All requesters</option>
                {initial.requesters.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </DataProtectionField>
            <DataProtectionField id="dp-req-filter-from" label="Requested from">
              <input
                id="dp-req-filter-from"
                type="date"
                value={draft.from}
                onChange={(event) => setDraft((prev) => ({ ...prev, from: event.target.value }))}
                className={dataProtectionFieldClass}
              />
            </DataProtectionField>
            <DataProtectionField id="dp-req-filter-to" label="Requested to">
              <input
                id="dp-req-filter-to"
                type="date"
                value={draft.to}
                onChange={(event) => setDraft((prev) => ({ ...prev, to: event.target.value }))}
                className={dataProtectionFieldClass}
              />
            </DataProtectionField>
            <DataProtectionField id="dp-req-filter-type" label="Record type">
              <select
                id="dp-req-filter-type"
                value={draft.recordType}
                onChange={(event) => setDraft((prev) => ({ ...prev, recordType: event.target.value }))}
                className={dataProtectionFieldClass}
              >
                <option value="ALL">All types</option>
                <option value="ADMISSIONS_LEAD">Admissions lead</option>
              </select>
            </DataProtectionField>
            <DataProtectionField id="dp-req-filter-sort" label="Sort">
              <select
                id="dp-req-filter-sort"
                value={draft.sort}
                onChange={(event) => setDraft((prev) => ({ ...prev, sort: event.target.value }))}
                className={dataProtectionFieldClass}
              >
                <option value="requested_desc">Newest first</option>
                <option value="requested_asc">Oldest first</option>
                <option value="reference">Request reference</option>
              </select>
            </DataProtectionField>
          </div>
        </AcademicDialog>
      ) : null}

      {selected ? (
        <AcademicDialog
          title="Deletion request review"
          description="Impact preview uses current database state. Approval does not permanently delete the record."
          size="lg"
          onClose={closeRequest}
          footer={
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              <Button type="button" size="compact" variant="outline" onClick={closeRequest}>
                Close
              </Button>
              {preview?.canReject ? (
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  disabled={acting || decisionReason.trim().length < 10}
                  onClick={() => void confirmReject()}
                >
                  Reject
                </Button>
              ) : null}
              {preview?.canApprove ? (
                <Button
                  type="button"
                  size="compact"
                  disabled={
                    acting ||
                    decisionReason.trim().length < 10 ||
                    confirmReference.trim() !== (preview.requestReference ?? "")
                  }
                  onClick={() => void confirmApprove()}
                >
                  Approve review
                </Button>
              ) : null}
            </div>
          }
        >
          <div className="space-y-4 text-sm">
            {previewLoading ? (
              <p className="text-muted-foreground">Loading impact preview…</p>
            ) : null}
            {previewError ? <p className="text-destructive">{previewError}</p> : null}
            {actionError ? <p className="text-destructive">{actionError}</p> : null}
            {actionMessage ? (
              <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
                {actionMessage}
              </p>
            ) : null}
            {preview && preview.code === "OK" ? (
              <>
                <dl className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Request</dt>
                    <dd className="font-mono font-semibold">{preview.requestReference}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Status</dt>
                    <dd className="font-medium">
                      {preview.status ? deletionRequestStatusLabel(preview.status) : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Lead</dt>
                    <dd>
                      {preview.displayName}
                      <div className="font-mono text-xs text-muted-foreground">
                        {preview.leadNumber}
                      </div>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Institution</dt>
                    <dd>{preview.institutionName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Requested by</dt>
                    <dd>{preview.requesterName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Requested</dt>
                    <dd>
                      {preview.requestedAt ? formatAdmissionDateTime(preview.requestedAt) : "—"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Request reason</dt>
                    <dd>{preview.requestReason}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Soft-delete state</dt>
                    <dd>{preview.softDeleted ? "Still soft-deleted" : "Lead restored / active"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Source</dt>
                    <dd>{preview.source || "—"}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Retention governance</dt>
                    <dd className="space-y-1">
                      <div>{preview.retentionNote}</div>
                      {preview.retentionGovernance ? (
                        <ul className="m-0 list-disc space-y-1 pl-5 text-muted-foreground">
                          <li>
                            Category:{" "}
                            {preview.retentionGovernance.recordCategory ?? "ADMISSIONS_LEAD"}
                          </li>
                          <li>
                            Eligibility:{" "}
                            {preview.retentionGovernance.eligibilityStatus ?? "REVIEW_REQUIRED"}
                          </li>
                          <li>
                            Soft status: {preview.retentionGovernance.softStatus ?? "REVIEW_REQUIRED"}
                          </li>
                          <li>
                            Policy:{" "}
                            {preview.retentionGovernance.policyId
                              ? `v${preview.retentionGovernance.policyVersion ?? "?"} (${preview.retentionGovernance.policyStatus ?? "ACTIVE"})`
                              : "None configured"}
                          </li>
                          <li>
                            Expiry:{" "}
                            {preview.retentionGovernance.retentionExpiresAt
                              ? formatAdmissionDateTime(
                                  preview.retentionGovernance.retentionExpiresAt,
                                )
                              : "Not verifiable"}
                          </li>
                          <li>
                            Active hold:{" "}
                            {preview.retentionGovernance.activeHold
                              ? `Yes (${preview.retentionGovernance.activeHoldCount})`
                              : "No"}
                          </li>
                          <li>Physical purge authorized: No</li>
                        </ul>
                      ) : (
                        <p className="m-0 text-amber-900">
                          Retention details unavailable. Fail closed — no purge.
                        </p>
                      )}
                      {preview.retentionGovernance?.blockingReasons?.length ? (
                        <ul className="m-0 list-disc space-y-1 pl-5 text-amber-900">
                          {preview.retentionGovernance.blockingReasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      ) : null}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Purge authorized</dt>
                    <dd>No</dd>
                  </div>
                </dl>

                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">Dependencies</p>
                  <ul className="m-0 list-disc space-y-1 pl-5 text-muted-foreground">
                    <li>Related applications: {preview.dependencies.applications}</li>
                    <li>
                      Converted applicant: {preview.dependencies.convertedApplicant ? "Yes" : "No"}
                    </li>
                    <li>Follow-ups: {preview.dependencies.followups}</li>
                    <li>Calls: {preview.dependencies.calls}</li>
                  </ul>
                </div>

                {preview.warnings.length > 0 ? (
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">Eligibility warnings</p>
                    <ul className="m-0 list-disc space-y-1 pl-5 text-amber-900">
                      {preview.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <p className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2">
                  {preview.expectedOutcome}
                </p>

                {preview.audit.length > 0 ? (
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">Audit timeline</p>
                    <ul className="m-0 space-y-2">
                      {preview.audit.map((item) => (
                        <li
                          key={`${item.at}-${item.action}-${item.requestId ?? ""}`}
                          className="rounded-md border border-[var(--issm-line)] px-3 py-2"
                        >
                          <div className="font-medium">{item.action}</div>
                          <div className="text-xs text-muted-foreground">
                            {formatAdmissionDateTime(item.at)}
                            {item.role ? ` · ${item.role}` : ""}
                            {item.result ? ` · ${item.result}` : ""}
                          </div>
                          {item.reason ? <div className="mt-1 text-xs">{item.reason}</div> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {preview.canApprove || preview.canReject ? (
                  <div className="space-y-3 rounded-md border border-[var(--issm-line)] p-3">
                    <p className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Decision
                    </p>
                    <p className="m-0 text-xs text-amber-950">
                      This approval does not permanently delete the record.
                    </p>
                    <DataProtectionField id="dp-req-decision-reason" label="Review reason">
                      <textarea
                        id="dp-req-decision-reason"
                        value={decisionReason}
                        onChange={(event) => setDecisionReason(event.target.value)}
                        rows={3}
                        className={`${dataProtectionFieldClass} h-auto min-h-[4.5rem] py-2`}
                        placeholder="Explain the governance decision (min. 10 characters)"
                      />
                    </DataProtectionField>
                    {preview.canApprove ? (
                      <DataProtectionField
                        id="dp-req-confirm"
                        label={`Type ${preview.requestReference ?? "request reference"} to confirm approval`}
                      >
                        <input
                          id="dp-req-confirm"
                          value={confirmReference}
                          onChange={(event) => setConfirmReference(event.target.value)}
                          className={dataProtectionFieldClass}
                          autoComplete="off"
                        />
                      </DataProtectionField>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : preview && !previewLoading ? (
              <p className="text-muted-foreground">{deletionRequestCodeLabel(preview.code)}</p>
            ) : null}
          </div>
        </AcademicDialog>
      ) : null}

      {batchRow ? (
        <AcademicDialog
          title="Batch deletion review"
          description="Decide individually or in bulk. Approval does not permanently delete records."
          size="lg"
          onClose={closeBatch}
          footer={
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              <Button type="button" size="compact" variant="outline" onClick={closeBatch}>
                Close
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={acting || batchReason.trim().length < 10}
                onClick={() =>
                  void decideBatch(
                    "REJECT",
                    batchSelectedIds.length > 0 ? batchSelectedIds : undefined,
                  )
                }
              >
                {batchSelectedIds.length > 0
                  ? `Reject selected (${batchSelectedIds.length})`
                  : "Reject all eligible"}
              </Button>
              <Button
                type="button"
                size="compact"
                disabled={
                  acting ||
                  batchReason.trim().length < 10 ||
                  batchConfirm.trim() !== batchRow.batchReference
                }
                onClick={() =>
                  void decideBatch(
                    "APPROVE",
                    batchSelectedIds.length > 0 ? batchSelectedIds : undefined,
                  )
                }
              >
                {batchSelectedIds.length > 0
                  ? `Approve selected (${batchSelectedIds.length})`
                  : "Approve all eligible"}
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-sm">
            {batchLoading ? <p className="text-muted-foreground">Loading batch…</p> : null}
            {batchError ? <p className="text-destructive">{batchError}</p> : null}
            {batchMessage ? (
              <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
                {batchMessage}
              </p>
            ) : null}
            {batchDetail && batchDetail.code === "OK" ? (
              <>
                <dl className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Batch</dt>
                    <dd className="font-mono font-semibold">{batchDetail.batchReference}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Status</dt>
                    <dd className="font-medium">
                      {batchDetail.status
                        ? deletionBatchStatusLabel(batchDetail.status)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Requested by</dt>
                    <dd>{batchDetail.requesterName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Requested</dt>
                    <dd>
                      {batchDetail.requestedAt
                        ? formatAdmissionDateTime(batchDetail.requestedAt)
                        : "—"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Common reason</dt>
                    <dd>{batchDetail.commonReason}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Items</dt>
                    <dd>
                      {batchDetail.itemTotal} total · {batchDetail.pendingTotal} pending ·{" "}
                      {batchDetail.approvedTotal} approved · {batchDetail.rejectedTotal} rejected
                    </dd>
                  </div>
                </dl>

                <div className="min-w-0 max-w-full overflow-x-auto rounded-md border border-[var(--issm-line)] max-[1024px]:[contain:inline-size]">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="px-2 py-2 font-semibold">Select</th>
                        <th className="px-2 py-2 font-semibold">Lead</th>
                        <th className="px-2 py-2 font-semibold">Archive reason</th>
                        <th className="px-2 py-2 font-semibold">Status</th>
                        <th className="px-2 py-2 font-semibold">Decision</th>
                      </tr>
                    </thead>
                    <tbody>
                      {batchDetail.items.map((item) => (
                        <tr
                          key={item.id}
                          className="border-b border-[var(--issm-line)]/70 last:border-b-0"
                        >
                          <td className="px-2 py-2">
                            <input
                              type="checkbox"
                              disabled={!item.decisionEligible}
                              checked={batchSelectedIds.includes(item.id)}
                              aria-label={`Select ${item.displayName}`}
                              onChange={() => {
                                if (!item.decisionEligible) return;
                                setBatchSelectedIds((current) =>
                                  current.includes(item.id)
                                    ? current.filter((id) => id !== item.id)
                                    : [...current, item.id],
                                );
                              }}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <div className="font-semibold">{item.displayName}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {item.leadNumber} · {item.requestReference}
                            </div>
                          </td>
                          <td className="max-w-[12rem] truncate px-2 py-2 text-xs">
                            {item.deletionReason ?? "—"}
                          </td>
                          <td className="px-2 py-2">
                            {deletionRequestStatusLabel(item.status)}
                            {!item.decisionEligible && item.status === "PENDING" ? (
                              <div className="text-[10px] text-muted-foreground">
                                {item.eligibility}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-2 py-2">
                            {item.decisionEligible ? (
                              <div className="flex flex-wrap gap-1">
                                <Button
                                  type="button"
                                  size="compact"
                                  variant="outline"
                                  disabled={acting || batchReason.trim().length < 10}
                                  onClick={() => void decideBatch("REJECT", [item.id])}
                                >
                                  Reject
                                </Button>
                                <Button
                                  type="button"
                                  size="compact"
                                  disabled={
                                    acting ||
                                    batchReason.trim().length < 10 ||
                                    batchConfirm.trim() !== batchRow.batchReference
                                  }
                                  onClick={() => void decideBatch("APPROVE", [item.id])}
                                >
                                  Approve
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-3 rounded-md border border-[var(--issm-line)] p-3">
                  <p className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Batch decision
                  </p>
                  <p className="m-0 text-xs text-amber-950">
                    Approve deletion review of selected or all eligible items? This does not
                    permanently delete data.
                  </p>
                  <DataProtectionField id="dp-batch-reason" label="Review reason">
                    <textarea
                      id="dp-batch-reason"
                      value={batchReason}
                      onChange={(event) => setBatchReason(event.target.value)}
                      rows={3}
                      className={`${dataProtectionFieldClass} h-auto min-h-[4.5rem] py-2`}
                      placeholder="Explain the governance decision (min. 10 characters)"
                    />
                  </DataProtectionField>
                  <DataProtectionField
                    id="dp-batch-confirm"
                    label={`Type ${batchRow.batchReference} to confirm approval`}
                  >
                    <input
                      id="dp-batch-confirm"
                      value={batchConfirm}
                      onChange={(event) => setBatchConfirm(event.target.value)}
                      className={dataProtectionFieldClass}
                      autoComplete="off"
                    />
                  </DataProtectionField>
                </div>
              </>
            ) : null}
          </div>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
