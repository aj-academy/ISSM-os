"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FileArchive, Filter, ShieldAlert } from "lucide-react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  DataProtectionEmptyState,
  DataProtectionField,
  DataProtectionSummaryStrip,
  DataProtectionToolbar,
  dataProtectionFieldClass,
} from "@/components/super-admin/data-protection/ui";
import { Button } from "@/components/ui/button";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  DOCUMENT_RECOVERY_OPERATION_STATUSES,
  documentRecoveryEligibilityLabel,
  documentRecoveryStatusLabel,
  type DocumentRecoveryListItem,
  type DocumentRecoveryListPayload,
  type DocumentRecoveryOperationStatus,
  type DocumentRestorePreview,
} from "@/lib/data-protection/document-recovery";
import {
  previewDocumentRestoreAction,
  restoreDocumentRecoveryAction,
} from "@/server/actions/data-protection-documents";

type AdvancedDraft = {
  institution: string;
  from: string;
  to: string;
  sort: string;
};

function statusClass(status: DocumentRecoveryOperationStatus) {
  if (status === "QUARANTINED") return "text-[var(--issm-navy)]";
  if (status === "RESTORED") return "text-emerald-700";
  if (status === "FAILED" || status === "NEEDS_RECONCILIATION") return "text-destructive";
  return "text-muted-foreground";
}

function countAdvancedFilters(draft: AdvancedDraft) {
  let count = 0;
  if (draft.institution && draft.institution !== "ALL") count += 1;
  if (draft.from) count += 1;
  if (draft.to) count += 1;
  if (draft.sort && draft.sort !== "initiated_desc") count += 1;
  return count;
}

function formatBytes(value: number | null) {
  if (value === null) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function shortId(value: string) {
  return value.slice(0, 8);
}

export function DataProtectionDocumentsWorkspace({
  initial,
  loadError,
  page,
  pageSize,
  enabled = false,
}: {
  initial: DocumentRecoveryListPayload;
  loadError?: string;
  page: number;
  pageSize: number;
  /** Server-evaluated ISSM_DOCUMENT_RECOVERY_ENABLED. Default off. */
  enabled?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<DocumentRecoveryListItem | null>(null);
  const [preview, setPreview] = useState<DocumentRestorePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmRef, setConfirmRef] = useState("");
  const [correlationId, setCorrelationId] = useState("");
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const q = searchParams.get("q") ?? "";
  const institution = searchParams.get("institution") ?? "ALL";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const status = searchParams.get("status") ?? "ALL";
  const sort = searchParams.get("sort") ?? "initiated_desc";
  const totalPages = Math.max(1, Math.ceil(initial.total / pageSize));

  const appliedAdvanced: AdvancedDraft = useMemo(
    () => ({ institution, from, to, sort }),
    [institution, from, to, sort],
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
      from: draft.from,
      to: draft.to,
      sort: draft.sort === "initiated_desc" ? "" : draft.sort,
    });
    setFiltersOpen(false);
  }

  function resetDraft() {
    setDraft({ institution: "ALL", from: "", to: "", sort: "initiated_desc" });
  }

  function clearAllFilters() {
    resetDraft();
    updateParams({ q: "", institution: "ALL", from: "", to: "", status: "ALL", sort: "" });
    setFiltersOpen(false);
  }

  function openRecord(row: DocumentRecoveryListItem) {
    setSelected(row);
    setPreview(null);
    setPreviewError(null);
    setConfirmRef("");
    setActionMessage(null);
    setActionError(null);
    setCorrelationId(crypto.randomUUID());
    setPreviewLoading(true);
    void previewDocumentRestoreAction(row.id).then((result) => {
      setPreviewLoading(false);
      if (!result.ok) {
        setPreviewError(result.message);
        return;
      }
      setPreview(result.preview);
    });
  }

  function closeRecord() {
    setSelected(null);
    setPreview(null);
    setActing(false);
  }

  async function confirmRestore() {
    if (!selected || !preview?.canRestore) return;
    setActing(true);
    setActionError(null);
    setActionMessage(null);
    const result = await restoreDocumentRecoveryAction({
      recoveryId: selected.id,
      confirmDocumentId: selected.documentId,
      correlationId,
    });
    setActing(false);
    if (!result.ok) {
      setActionError(result.message);
      return;
    }
    setActionMessage(
      result.result.idempotent
        ? "This document was already restored."
        : "Document restored. The original file was verified and no file was deleted.",
    );
    setPreview({
      ...preview,
      canRestore: false,
      item: { ...preview.item, operationStatus: "RESTORED", canRestore: false },
    });
    startTransition(() => router.refresh());
  }

  const summary = initial.summary;
  const emptyBecauseFilters = initial.items.length === 0 && hasAnyListFilters;
  const trulyEmpty = initial.items.length === 0 && !hasAnyListFilters && summary.total === 0;
  const unavailable = initial.code === "UNAVAILABLE";

  if (!enabled) {
    return (
      <div className="space-y-4">
        <p className="rounded-[10px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Document Recovery is not yet enabled on this environment. Quarantine and restore
          operations stay disabled until an owner-approved configuration review turns the feature
          on. Existing document upload and viewing workflows are unchanged.
        </p>
        <DataProtectionEmptyState
          icon={<FileArchive className="h-8 w-8" strokeWidth={1.5} />}
          title="Document Recovery not yet enabled"
          description="No quarantine or restore controls are available while the rollout gate is off."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {loadError ? (
        <p className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {loadError}
        </p>
      ) : null}

      {unavailable ? (
        <p className="rounded-[10px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Document recovery is not available in this environment yet. Apply the Phase 4 database
          migration before using this screen in production.
        </p>
      ) : null}

      <DataProtectionSummaryStrip
        ariaLabel="Document recovery summary"
        items={[
          { label: "Quarantined", value: summary.quarantined },
          { label: "Restored", value: summary.restored },
          { label: "In progress", value: summary.inProgress },
          { label: "Needs attention", value: summary.needsAttention },
          { label: "Total", value: summary.total },
        ]}
      />

      <p className="text-sm leading-relaxed text-muted-foreground">
        Admissions staff can remove documents of category Other that are Uploaded or Rejected. Removal
        quarantines a verified copy and hides the document; the original file is retained. Restore
        re-verifies the copy and makes the document visible again.
      </p>

      <DataProtectionToolbar>
        <DataProtectionField
          id="dp-doc-search"
          label="Search"
          className="sm:min-w-[14rem] sm:flex-[1.4]"
        >
          <input
            id="dp-doc-search"
            defaultValue={q}
            placeholder="Recovery id, document id, or reason"
            className={dataProtectionFieldClass}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                updateParams({ q: (event.target as HTMLInputElement).value.trim() });
              }
            }}
            onBlur={(event) => updateParams({ q: event.target.value.trim() })}
          />
        </DataProtectionField>
        <DataProtectionField id="dp-doc-status" label="Status" className="sm:max-w-[14rem]">
          <select
            id="dp-doc-status"
            value={status}
            onChange={(event) => updateParams({ status: event.target.value })}
            className={dataProtectionFieldClass}
          >
            <option value="ALL">All</option>
            {DOCUMENT_RECOVERY_OPERATION_STATUSES.map((value) => (
              <option key={value} value={value}>
                {documentRecoveryStatusLabel(value)}
              </option>
            ))}
          </select>
        </DataProtectionField>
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
              <FileArchive className="h-8 w-8" strokeWidth={1.5} />
            ) : (
              <ShieldAlert className="h-8 w-8" strokeWidth={1.5} />
            )
          }
          title={
            trulyEmpty
              ? "No quarantined documents"
              : emptyBecauseFilters
                ? "No matching documents"
                : "No documents in this view"
          }
          description={
            trulyEmpty
              ? "When Admissions staff remove an eligible document, a recovery record appears here."
              : emptyBecauseFilters
                ? "Nothing matches the current search or filters. Adjust Filters or clear them to see records again."
                : "Document recovery records that match this status will appear here."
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2.5 font-semibold">Document</th>
                  <th className="px-3 py-2.5 font-semibold">Institution</th>
                  <th className="px-3 py-2.5 font-semibold">Removed by</th>
                  <th className="px-3 py-2.5 font-semibold">Removed</th>
                  <th className="px-3 py-2.5 font-semibold">Reason</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {initial.items.map((row) => (
                  <tr key={row.id} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[var(--issm-navy)]">
                        {row.originalFileName ?? "Document"}
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {shortId(row.documentId)} · {formatBytes(row.fileSizeBytes)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">{row.institutionName}</td>
                    <td className="px-3 py-2.5">{row.initiatedByName ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {formatAdmissionDateTime(row.initiatedAt)}
                    </td>
                    <td className="max-w-[14rem] truncate px-3 py-2.5" title={row.quarantineReason}>
                      {row.quarantineReason || "—"}
                    </td>
                    <td className={`px-3 py-2.5 font-medium ${statusClass(row.operationStatus)}`}>
                      {documentRecoveryStatusLabel(row.operationStatus)}
                    </td>
                    <td className="px-3 py-2.5">
                      <Button type="button" size="compact" variant="outline" onClick={() => openRecord(row)}>
                        {row.canRestore ? "Review & restore" : "View"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">
          {initial.total === 0
            ? "0 records"
            : `${initial.offset + 1}–${Math.min(initial.offset + initial.items.length, initial.total)} of ${initial.total}`}
        </span>
        <div className="flex gap-2">
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pending || page <= 1}
            onClick={() => updateParams({ page: String(page - 1) })}
          >
            Previous
          </Button>
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pending || page >= totalPages}
            onClick={() => updateParams({ page: String(page + 1) })}
          >
            Next
          </Button>
        </div>
      </div>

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
            <DataProtectionField id="dp-doc-filter-institution" label="Institution">
              <select
                id="dp-doc-filter-institution"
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
            <DataProtectionField id="dp-doc-filter-sort" label="Sort">
              <select
                id="dp-doc-filter-sort"
                value={draft.sort}
                onChange={(event) => setDraft((prev) => ({ ...prev, sort: event.target.value }))}
                className={dataProtectionFieldClass}
              >
                <option value="initiated_desc">Newest first</option>
                <option value="initiated_asc">Oldest first</option>
              </select>
            </DataProtectionField>
            <DataProtectionField id="dp-doc-filter-from" label="Removed from">
              <input
                id="dp-doc-filter-from"
                type="date"
                value={draft.from}
                onChange={(event) => setDraft((prev) => ({ ...prev, from: event.target.value }))}
                className={dataProtectionFieldClass}
              />
            </DataProtectionField>
            <DataProtectionField id="dp-doc-filter-to" label="Removed to">
              <input
                id="dp-doc-filter-to"
                type="date"
                value={draft.to}
                onChange={(event) => setDraft((prev) => ({ ...prev, to: event.target.value }))}
                className={dataProtectionFieldClass}
              />
            </DataProtectionField>
          </div>
        </AcademicDialog>
      ) : null}

      {selected ? (
        <AcademicDialog
          title="Document recovery"
          description="Restore re-verifies the quarantined copy before the document becomes visible. No file is deleted."
          size="lg"
          onClose={closeRecord}
          footer={
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              <Button type="button" size="compact" variant="outline" onClick={closeRecord}>
                Close
              </Button>
              {preview?.canRestore ? (
                <Button
                  type="button"
                  size="compact"
                  disabled={acting || confirmRef.trim() !== shortId(selected.documentId)}
                  onClick={() => void confirmRestore()}
                >
                  {acting ? "Restoring…" : "Restore document"}
                </Button>
              ) : null}
            </div>
          }
        >
          <div className="space-y-4 text-sm">
            {previewLoading ? <p className="text-muted-foreground">Loading restore preview…</p> : null}
            {previewError ? <p className="text-destructive">{previewError}</p> : null}
            {actionError ? <p className="text-destructive">{actionError}</p> : null}
            {actionMessage ? (
              <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
                {actionMessage}
              </p>
            ) : null}
            {preview ? (
              <>
                <dl className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Document</dt>
                    <dd className="font-semibold">
                      {preview.item.originalFileName ?? "Document"}
                      <div className="font-mono text-xs font-normal text-muted-foreground">
                        {shortId(preview.item.documentId)}
                      </div>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Status</dt>
                    <dd className={`font-medium ${statusClass(preview.item.operationStatus)}`}>
                      {documentRecoveryStatusLabel(preview.item.operationStatus)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Institution</dt>
                    <dd>{preview.item.institutionName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Eligibility</dt>
                    <dd>{documentRecoveryEligibilityLabel(preview.item.eligibility)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Removed by</dt>
                    <dd>{preview.item.initiatedByName ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Removed</dt>
                    <dd>
                      {preview.item.initiatedAt
                        ? formatAdmissionDateTime(preview.item.initiatedAt)
                        : "—"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Removal reason</dt>
                    <dd>{preview.item.quarantineReason || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">File</dt>
                    <dd>
                      {preview.item.contentType ?? "—"} · {formatBytes(preview.item.fileSizeBytes)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Checksum (SHA-256)</dt>
                    <dd className="font-mono text-xs">{preview.item.checksumPrefix ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Original file retained</dt>
                    <dd>Yes</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Purge authorized</dt>
                    <dd>No</dd>
                  </div>
                  {preview.item.restoredAt ? (
                    <div>
                      <dt className="text-xs text-muted-foreground">Restored</dt>
                      <dd>
                        {formatAdmissionDateTime(preview.item.restoredAt)}
                        {preview.item.restoredByName ? ` · ${preview.item.restoredByName}` : ""}
                      </dd>
                    </div>
                  ) : null}
                  {preview.item.failureReason ? (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-muted-foreground">Failure</dt>
                      <dd className="text-destructive">
                        {preview.item.failureCode ? `${preview.item.failureCode}: ` : ""}
                        {preview.item.failureReason}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                {preview.warnings.length > 0 ? (
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">Warnings</p>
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

                {preview.canRestore ? (
                  <div className="space-y-3 rounded-md border border-[var(--issm-line)] p-3">
                    <p className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Confirm restore
                    </p>
                    <DataProtectionField
                      id="dp-doc-confirm"
                      label={`Type ${shortId(selected.documentId)} to confirm`}
                    >
                      <input
                        id="dp-doc-confirm"
                        value={confirmRef}
                        onChange={(event) => setConfirmRef(event.target.value)}
                        className={dataProtectionFieldClass}
                        autoComplete="off"
                      />
                    </DataProtectionField>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
