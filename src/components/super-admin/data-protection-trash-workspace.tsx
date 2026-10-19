"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Filter, Inbox, ShieldAlert, Trash2 } from "lucide-react";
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
  leadRestoreCodeLabel,
  type DeletedLeadListItem,
  type LeadRestorePreview,
} from "@/lib/data-protection/lead-restore";
import {
  informationalCoverageEntries,
  recoverableCoverageEntries,
  trashCoverageStatusLabel,
  trashEntityTypeLabel,
  trashModuleLabel,
  type CentralizedTrashItem,
  type CentralizedTrashListPayload,
  type CentralizedTrashModuleFilter,
} from "@/lib/data-protection/trash-registry";
import {
  previewCentralizedTrashRestoreAction,
  restoreCentralizedTrashRecordAction,
} from "@/server/actions/data-protection-trash";

type TrashRow = DeletedLeadListItem & CentralizedTrashItem;
type CentralizedTrashList = CentralizedTrashListPayload & { items: TrashRow[] };

type AdvancedDraft = {
  institution: string;
  deletedBy: string;
  from: string;
  to: string;
  sort: string;
};

function statusClass(code: DeletedLeadListItem["code"]) {
  if (code === "ELIGIBLE") return "text-[var(--issm-navy)]";
  if (code === "ALREADY_RESTORED" || code === "RESTORED") return "text-muted-foreground";
  if (code === "DUPLICATE_CONFLICT" || code === "DEPENDENCY_CONFLICT" || code === "RESTORE_FAILED") {
    return "text-destructive";
  }
  return "text-foreground";
}

function countAdvancedFilters(draft: AdvancedDraft) {
  let count = 0;
  if (draft.institution && draft.institution !== "ALL") count += 1;
  if (draft.deletedBy && draft.deletedBy !== "ALL") count += 1;
  if (draft.from) count += 1;
  if (draft.to) count += 1;
  if (draft.sort && draft.sort !== "deleted_desc") count += 1;
  return count;
}

export function DataProtectionTrashWorkspace({
  initial,
  loadError,
  page,
  pageSize,
}: {
  initial: CentralizedTrashList;
  loadError?: string;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<TrashRow | null>(null);
  const [preview, setPreview] = useState<LeadRestorePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmValue, setConfirmValue] = useState("");
  const [requestId, setRequestId] = useState("");
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [coverageOpen, setCoverageOpen] = useState(false);

  const q = searchParams.get("q") ?? "";
  const institution = searchParams.get("institution") ?? "ALL";
  const deletedBy = searchParams.get("deletedBy") ?? "ALL";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const status = searchParams.get("status") ?? "ALL";
  const sort = searchParams.get("sort") ?? "deleted_desc";
  const moduleFilter = (searchParams.get("module") ??
    initial.moduleFilter ??
    "ALL") as CentralizedTrashModuleFilter;
  const totalPages = Math.max(1, Math.ceil(initial.total / pageSize));

  const appliedAdvanced: AdvancedDraft = useMemo(
    () => ({ institution, deletedBy, from, to, sort }),
    [institution, deletedBy, from, to, sort],
  );
  const [draft, setDraft] = useState<AdvancedDraft>(appliedAdvanced);
  const activeFilterCount = countAdvancedFilters(appliedAdvanced);
  const hasAdvancedFilters = activeFilterCount > 0;
  const hasAnyListFilters =
    hasAdvancedFilters || Boolean(q.trim()) || status !== "ALL" || moduleFilter !== "ALL";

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
      deletedBy: draft.deletedBy,
      from: draft.from,
      to: draft.to,
      sort: draft.sort,
    });
    setFiltersOpen(false);
  }

  function resetDraft() {
    setDraft({
      institution: "ALL",
      deletedBy: "ALL",
      from: "",
      to: "",
      sort: "deleted_desc",
    });
  }

  function clearAllFilters() {
    setDraft({
      institution: "ALL",
      deletedBy: "ALL",
      from: "",
      to: "",
      sort: "deleted_desc",
    });
    updateParams({
      q: "",
      institution: "ALL",
      deletedBy: "ALL",
      from: "",
      to: "",
      status: "ALL",
      sort: "deleted_desc",
      module: "ALL",
    });
    setFiltersOpen(false);
  }

  function openRow(row: TrashRow) {
    setSelected(row);
    setPreview(null);
    setPreviewError(null);
    setConfirmValue("");
    setRestoreMessage(null);
    setRestoreError(null);
    setRequestId(crypto.randomUUID());
    setPreviewLoading(true);
    void previewCentralizedTrashRestoreAction({
      entityType: row.entityType,
      recordId: row.recordId,
    }).then((result) => {
      setPreviewLoading(false);
      if (!result.ok) {
        setPreviewError(result.message);
        return;
      }
      setPreview(result.preview);
    });
  }

  function closeRow() {
    setSelected(null);
    setPreview(null);
    setRestoring(false);
  }

  async function confirmRestore() {
    if (!selected || !preview || preview.code !== "ELIGIBLE") return;
    setRestoring(true);
    setRestoreError(null);
    setRestoreMessage(null);
    const result = await restoreCentralizedTrashRecordAction({
      entityType: selected.entityType,
      recordId: selected.recordId,
      confirmReference: confirmValue,
      requestId,
    });
    setRestoring(false);
    if (!result.ok) {
      setRestoreError(result.message);
      return;
    }
    setPreview(result.preview);
    if (result.preview.code === "RESTORED" || result.preview.code === "ALREADY_RESTORED") {
      setRestoreMessage(
        result.preview.idempotent
          ? "This restore was already completed."
          : "The original record is active again. No message was sent.",
      );
      startTransition(() => router.refresh());
      return;
    }
    setRestoreError(result.preview.message ?? leadRestoreCodeLabel(result.preview.code));
  }

  const summary = initial.summary;
  const emptyBecauseFilters = initial.items.length === 0 && hasAnyListFilters;
  const trashTrulyEmpty =
    initial.items.length === 0 && !hasAnyListFilters && summary.totalDeleted === 0;
  const recoverable = recoverableCoverageEntries();
  const informational = informationalCoverageEntries();

  return (
    <div className="space-y-4">
      {loadError ? (
        <p className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {loadError}
        </p>
      ) : null}

      <DataProtectionSummaryStrip
        ariaLabel="Trash overview"
        items={[
          { label: "In supported trash", value: summary.totalDeleted },
          { label: "Eligible", value: summary.eligible },
          { label: "Deleted in 7 days", value: summary.recentlyDeleted },
          { label: "Restored", value: summary.restored },
          { label: "Conflicts", value: summary.conflicts },
        ]}
      />

      <div className="flex flex-col gap-3 rounded-[12px] border border-[var(--issm-line)] bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Module coverage">
          {(["ALL", "ADMISSIONS"] as const).map((module) => {
            const active = moduleFilter === module;
            return (
              <Button
                key={module}
                type="button"
                size="compact"
                variant={active ? "default" : "outline"}
                aria-pressed={active}
                onClick={() => updateParams({ module })}
              >
                {trashModuleLabel(module)}
              </Button>
            );
          })}
        </div>
        <Button type="button" size="compact" variant="ghost" onClick={() => setCoverageOpen(true)}>
          <ShieldAlert className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Coverage notes
        </Button>
      </div>

      <p className="text-sm leading-relaxed text-muted-foreground">{initial.coverageNote}</p>

      <DataProtectionToolbar>
        <DataProtectionField id="dp-trash-search" label="Search" className="sm:min-w-[14rem] sm:flex-[1.4]">
          <input
            id="dp-trash-search"
            defaultValue={q}
            placeholder="Record reference or name"
            className={dataProtectionFieldClass}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                updateParams({ q: (event.target as HTMLInputElement).value.trim() });
              }
            }}
            onBlur={(event) => updateParams({ q: event.target.value.trim() })}
          />
        </DataProtectionField>
        <DataProtectionField id="dp-trash-status" label="Status" className="sm:max-w-[12rem]">
          <select
            id="dp-trash-status"
            value={status}
            onChange={(event) => updateParams({ status: event.target.value })}
            className={dataProtectionFieldClass}
          >
            <option value="ALL">In trash</option>
            <option value="ELIGIBLE">Eligible</option>
            <option value="ALREADY_RESTORED">Restored</option>
            <option value="CONFLICT">Conflicts</option>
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
            trashTrulyEmpty ? (
              <Inbox className="h-8 w-8" strokeWidth={1.5} />
            ) : (
              <Trash2 className="h-8 w-8" strokeWidth={1.5} />
            )
          }
          title={
            trashTrulyEmpty
              ? "No deleted records"
              : emptyBecauseFilters
                ? "No matching trash records"
                : "No deleted records in this view"
          }
          description={
            trashTrulyEmpty
              ? "There are currently no soft-deleted records in supported trash. Phase 3 recovery covers Admissions leads only."
              : emptyBecauseFilters
                ? "Nothing matches the current search or filters. Adjust Filters or clear them to see supported trash again."
                : "Soft-deleted records that match this module and status will appear here."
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
                  <th className="px-3 py-2.5 font-semibold">Reference</th>
                  <th className="px-3 py-2.5 font-semibold">Type</th>
                  <th className="px-3 py-2.5 font-semibold">Module</th>
                  <th className="px-3 py-2.5 font-semibold">Institution</th>
                  <th className="px-3 py-2.5 font-semibold">Campus</th>
                  <th className="px-3 py-2.5 font-semibold">Deleted by</th>
                  <th className="px-3 py-2.5 font-semibold">Deleted</th>
                  <th className="px-3 py-2.5 font-semibold">Reason</th>
                  <th className="px-3 py-2.5 font-semibold">Governance</th>
                  <th className="px-3 py-2.5 font-semibold">Recovery</th>
                </tr>
              </thead>
              <tbody>
                {initial.items.map((row) => (
                  <tr key={`${row.entityType}-${row.recordId}`} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                    <td className="px-3 py-2.5">
                      <div className="mb-1">
                        <span className="inline-flex rounded border border-[var(--issm-line)] bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-navy)]">
                          Archived
                        </span>
                      </div>
                      <button
                        type="button"
                        className="text-left font-semibold text-[var(--issm-navy)] underline-offset-2 hover:underline"
                        onClick={() => openRow(row)}
                      >
                        {row.displayName}
                      </button>
                      <div className="font-mono text-xs text-muted-foreground">{row.reference}</div>
                    </td>
                    <td className="px-3 py-2.5">{trashEntityTypeLabel(row.entityType)}</td>
                    <td className="px-3 py-2.5">{trashModuleLabel(row.module)}</td>
                    <td className="px-3 py-2.5">{row.institutionName}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {row.campusSupported ? row.campusName || "—" : "Not stored"}
                    </td>
                    <td className="px-3 py-2.5">{row.deletedByName || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {formatAdmissionDateTime(row.deletedAt)}
                    </td>
                    <td className="max-w-[12rem] truncate px-3 py-2.5 text-muted-foreground" title={row.deletionReason || undefined}>
                      {row.deletionReason || "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.governanceSoftLabel ? (
                        <span className="inline-flex rounded border border-[var(--issm-line)] bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-navy)]">
                          {row.governanceSoftLabel}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className={`px-3 py-2.5 font-medium ${statusClass(row.code)}`}>
                      {leadRestoreCodeLabel(row.code)}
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
          description="Advanced filters apply when you confirm. Search, Status, and Module stay on the page."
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
            <DataProtectionField id="dp-filter-institution" label="Institution">
              <select
                id="dp-filter-institution"
                value={draft.institution}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, institution: event.target.value }))
                }
                className={dataProtectionFieldClass}
              >
                <option value="ALL">All institutions</option>
                {initial.institutions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </DataProtectionField>
            <DataProtectionField id="dp-filter-deleted-by" label="Deleted by">
              <select
                id="dp-filter-deleted-by"
                value={draft.deletedBy}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, deletedBy: event.target.value }))
                }
                className={dataProtectionFieldClass}
              >
                <option value="ALL">Anyone</option>
                {initial.deletedBy.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </DataProtectionField>
            <DataProtectionField id="dp-filter-from" label="Deleted from">
              <input
                id="dp-filter-from"
                type="date"
                value={draft.from}
                onChange={(event) => setDraft((prev) => ({ ...prev, from: event.target.value }))}
                className={dataProtectionFieldClass}
              />
            </DataProtectionField>
            <DataProtectionField id="dp-filter-to" label="Deleted to">
              <input
                id="dp-filter-to"
                type="date"
                value={draft.to}
                onChange={(event) => setDraft((prev) => ({ ...prev, to: event.target.value }))}
                className={dataProtectionFieldClass}
              />
            </DataProtectionField>
            <DataProtectionField id="dp-filter-sort" label="Sort" className="sm:col-span-2">
              <select
                id="dp-filter-sort"
                value={draft.sort}
                onChange={(event) => setDraft((prev) => ({ ...prev, sort: event.target.value }))}
                className={dataProtectionFieldClass}
              >
                <option value="deleted_desc">Newest deleted</option>
                <option value="deleted_asc">Oldest deleted</option>
                <option value="reference">Record reference</option>
              </select>
            </DataProtectionField>
            <DataProtectionField id="dp-filter-campus" label="Campus" className="sm:col-span-2">
              <input
                id="dp-filter-campus"
                disabled
                value="Not stored on Admissions leads"
                className={`${dataProtectionFieldClass} opacity-70`}
                aria-describedby="dp-filter-campus-help"
              />
              <span id="dp-filter-campus-help" className="mt-1 block text-xs text-muted-foreground">
                Campus filtering is not available for Admissions leads because campus is not stored on
                these records.
              </span>
            </DataProtectionField>
          </div>
        </AcademicDialog>
      ) : null}

      {coverageOpen ? (
        <AcademicDialog
          title="Module coverage"
          description="Phase 3 exposes only record types with proven soft-delete and restore evidence."
          size="md"
          onClose={() => setCoverageOpen(false)}
          footer={
            <Button type="button" size="compact" variant="outline" onClick={() => setCoverageOpen(false)}>
              Close
            </Button>
          }
        >
          <div className="space-y-4 text-sm">
            <div>
              <p className="font-medium text-foreground">Recoverable now</p>
              <ul className="mt-2 space-y-2 text-muted-foreground">
                {recoverable.map((row) => (
                  <li key={row.entityType}>
                    <span className="font-medium text-foreground">{row.label}</span>
                    {" · "}
                    {trashModuleLabel(row.module)} · {trashCoverageStatusLabel(row.status)}
                    <div className="text-xs">{row.evidence}</div>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-medium text-foreground">Not actionable in this release</p>
              <ul className="mt-2 space-y-2 text-muted-foreground">
                {informational.map((row) => (
                  <li key={row.entityType}>
                    <span className="font-medium text-foreground">{row.label}</span>
                    {" · "}
                    {trashModuleLabel(row.module)} · {trashCoverageStatusLabel(row.status)}
                    <div className="text-xs">{row.evidence}</div>
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-xs text-muted-foreground">
              Permanent deletion, document recovery, and automated purge are out of scope.
            </p>
          </div>
        </AcademicDialog>
      ) : null}

      {selected ? (
        <AcademicDialog
          title={selected.displayName}
          subtitle={selected.reference}
          description="Restore returns the original record. It does not send messages or create downstream enrolment or placement data."
          size="md"
          onClose={closeRow}
          loading={previewLoading}
          error={previewError}
          onRetry={() => openRow(selected)}
          footer={
            preview?.code === "ELIGIBLE" ? (
              <>
                <Button type="button" size="compact" variant="outline" onClick={closeRow} disabled={restoring}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="compact"
                  disabled={restoring || confirmValue.trim() !== preview.leadNumber}
                  onClick={() => {
                    void confirmRestore();
                  }}
                >
                  {restoring ? "Restoring…" : "Restore lead"}
                </Button>
              </>
            ) : (
              <Button type="button" size="compact" variant="outline" onClick={closeRow}>
                Close
              </Button>
            )
          }
        >
          {preview ? (
            <div className="space-y-4 text-sm">
              <dl className="grid gap-2 sm:grid-cols-2">
                <Detail label="Module" value={trashModuleLabel(selected.module)} />
                <Detail label="Record type" value={trashEntityTypeLabel(selected.entityType)} />
                <Detail label="Institution" value={preview.institutionName || "—"} />
                <Detail label="Campus" value="Not stored on this lead" />
                <Detail label="Source" value={preview.source || "—"} />
                <Detail label="Deleted" value={preview.deletedAt ? formatAdmissionDateTime(preview.deletedAt) : "—"} />
                <Detail label="Deleted by" value={preview.deletedByName || "—"} />
                <Detail label="Deletion reason" value={preview.deletionReason || "Not recorded"} />
                <Detail label="Eligibility" value={leadRestoreCodeLabel(preview.code)} />
                <Detail label="Permission" value="Canonical GLOBAL_SUPER_ADMIN" />
              </dl>
              <div>
                <p className="font-medium text-foreground">Related records kept in place</p>
                <p className="text-muted-foreground">
                  {preview.dependencies.followups} follow-ups, {preview.dependencies.calls} calls,{" "}
                  {preview.dependencies.activityEvents} activity events,{" "}
                  {preview.dependencies.communicationJobs} communication jobs,{" "}
                  {preview.dependencies.reminders} reminders.
                </p>
              </div>
              {preview.warnings.map((warning) => (
                <p key={warning} className="text-destructive">
                  {warning}
                </p>
              ))}
              {preview.expectedOutcome ? <p>{preview.expectedOutcome}</p> : null}
              {preview.code === "ELIGIBLE" && preview.leadNumber ? (
                <label className="block">
                  <span className="mb-1 block text-muted-foreground">
                    Type {preview.leadNumber} to confirm
                  </span>
                  <input
                    value={confirmValue}
                    onChange={(event) => setConfirmValue(event.target.value)}
                    className={dataProtectionFieldClass}
                    autoComplete="off"
                    aria-label="Record reference confirmation"
                  />
                </label>
              ) : null}
              {restoreMessage ? <p className="text-[var(--issm-navy)]">{restoreMessage}</p> : null}
              {restoreError ? <p className="text-destructive">{restoreError}</p> : null}
              <div>
                <p className="font-medium text-foreground">Audit</p>
                {preview.audit.length === 0 ? (
                  <p className="text-muted-foreground">No delete or restore audit rows for this record.</p>
                ) : (
                  <ul className="mt-1 space-y-1 text-muted-foreground">
                    {preview.audit.map((row) => (
                      <li key={`${row.at}-${row.action}-${row.requestId ?? ""}`}>
                        {formatAdmissionDateTime(row.at)} · {row.action}
                        {row.result ? ` · ${row.result}` : ""}
                        {row.role ? ` · ${row.role}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </AcademicDialog>
      ) : null}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
