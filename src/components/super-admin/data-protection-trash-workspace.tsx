"use client";

import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Filter, Inbox, Trash2 } from "lucide-react";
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
  type DeletedLeadTrashList,
  type LeadRestorePreview,
} from "@/lib/data-protection/lead-restore";
import {
  previewAdmissionLeadRestoreAction,
  restoreAdmissionLeadAction,
} from "@/server/actions/data-protection-leads";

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
  initial: DeletedLeadTrashList;
  loadError?: string;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<DeletedLeadListItem | null>(null);
  const [preview, setPreview] = useState<LeadRestorePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmValue, setConfirmValue] = useState("");
  const [requestId, setRequestId] = useState("");
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const q = searchParams.get("q") ?? "";
  const institution = searchParams.get("institution") ?? "ALL";
  const deletedBy = searchParams.get("deletedBy") ?? "ALL";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const status = searchParams.get("status") ?? "ALL";
  const sort = searchParams.get("sort") ?? "deleted_desc";
  const totalPages = Math.max(1, Math.ceil(initial.total / pageSize));

  const appliedAdvanced: AdvancedDraft = useMemo(
    () => ({ institution, deletedBy, from, to, sort }),
    [institution, deletedBy, from, to, sort],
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
    });
    setFiltersOpen(false);
  }

  function openLead(row: DeletedLeadListItem) {
    setSelected(row);
    setPreview(null);
    setPreviewError(null);
    setConfirmValue("");
    setRestoreMessage(null);
    setRestoreError(null);
    setRequestId(crypto.randomUUID());
    setPreviewLoading(true);
    void previewAdmissionLeadRestoreAction(row.leadId).then((result) => {
      setPreviewLoading(false);
      if (!result.ok) {
        setPreviewError(result.message);
        return;
      }
      setPreview(result.preview);
    });
  }

  function closeLead() {
    setSelected(null);
    setPreview(null);
    setRestoring(false);
  }

  async function confirmRestore() {
    if (!selected || !preview || preview.code !== "ELIGIBLE") return;
    setRestoring(true);
    setRestoreError(null);
    setRestoreMessage(null);
    const result = await restoreAdmissionLeadAction({
      leadId: selected.leadId,
      confirmLeadNumber: confirmValue,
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
          : "The original lead is active again. No message was sent.",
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

  return (
    <div className="space-y-4">
      {loadError ? (
        <p className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {loadError}
        </p>
      ) : null}

      <DataProtectionSummaryStrip
        items={[
          { label: "Deleted leads", value: summary.totalDeleted },
          { label: "Eligible", value: summary.eligible },
          { label: "Deleted in 7 days", value: summary.recentlyDeleted },
          { label: "Restored", value: summary.restored },
          { label: "Conflicts", value: summary.conflicts },
        ]}
      />

      <p className="text-sm leading-relaxed text-muted-foreground">
        Admissions leads only. Campus is not stored on these records, so this list is not filtered by
        campus. Other modules are not part of this release.
      </p>

      <DataProtectionToolbar>
        <DataProtectionField id="dp-trash-search" label="Search" className="sm:min-w-[14rem] sm:flex-[1.4]">
          <input
            id="dp-trash-search"
            defaultValue={q}
            placeholder="Lead reference or name"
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
          icon={trashTrulyEmpty ? <Inbox className="h-8 w-8" strokeWidth={1.5} /> : <Trash2 className="h-8 w-8" strokeWidth={1.5} />}
          title={
            trashTrulyEmpty
              ? "No deleted records"
              : emptyBecauseFilters
                ? "No matching deleted leads"
                : "No deleted leads in this view"
          }
          description={
            trashTrulyEmpty
              ? "There are currently no soft-deleted Admissions leads in Trash. When a lead is deleted from Admissions CRM, it will appear here for Global Super Admin recovery."
              : emptyBecauseFilters
                ? "Nothing matches the current search or filters. Adjust Filters or clear them to see deleted leads again."
                : "Soft-deleted Admissions leads that match this status will appear here."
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
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2.5 font-semibold">Lead</th>
                  <th className="px-3 py-2.5 font-semibold">Institution</th>
                  <th className="px-3 py-2.5 font-semibold">Source</th>
                  <th className="px-3 py-2.5 font-semibold">Deleted by</th>
                  <th className="px-3 py-2.5 font-semibold">Deleted</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {initial.items.map((row) => (
                  <tr key={row.leadId} className="border-b border-[var(--issm-line)]/70 last:border-b-0">
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        className="text-left font-semibold text-[var(--issm-navy)] underline-offset-2 hover:underline"
                        onClick={() => openLead(row)}
                      >
                        {row.displayName}
                      </button>
                      <div className="font-mono text-xs text-muted-foreground">{row.leadNumber}</div>
                    </td>
                    <td className="px-3 py-2.5">{row.institutionName}</td>
                    <td className="px-3 py-2.5">{row.source || "—"}</td>
                    <td className="px-3 py-2.5">{row.deletedByName || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {formatAdmissionDateTime(row.deletedAt)}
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
                <option value="reference">Lead reference</option>
              </select>
            </DataProtectionField>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Campus filtering is not available for Admissions leads because campus is not stored on
            these records.
          </p>
        </AcademicDialog>
      ) : null}

      {selected ? (
        <AcademicDialog
          title={selected.displayName}
          subtitle={selected.leadNumber}
          description="Restore returns the original lead. It does not send messages or create an application."
          size="md"
          onClose={closeLead}
          loading={previewLoading}
          error={previewError}
          onRetry={() => openLead(selected)}
          footer={
            preview?.code === "ELIGIBLE" ? (
              <>
                <Button type="button" size="compact" variant="outline" onClick={closeLead} disabled={restoring}>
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
              <Button type="button" size="compact" variant="outline" onClick={closeLead}>
                Close
              </Button>
            )
          }
        >
          {preview ? (
            <div className="space-y-4 text-sm">
              <dl className="grid gap-2 sm:grid-cols-2">
                <Detail label="Institution" value={preview.institutionName || "—"} />
                <Detail label="Campus" value="Not stored on this lead" />
                <Detail label="Source" value={preview.source || "—"} />
                <Detail label="Deleted" value={preview.deletedAt ? formatAdmissionDateTime(preview.deletedAt) : "—"} />
                <Detail label="Deleted by" value={preview.deletedByName || "—"} />
                <Detail label="Deletion reason" value={preview.deletionReason || "Not recorded"} />
                <Detail label="Eligibility" value={leadRestoreCodeLabel(preview.code)} />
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
                    aria-label="Lead reference confirmation"
                  />
                </label>
              ) : null}
              {restoreMessage ? <p className="text-[var(--issm-navy)]">{restoreMessage}</p> : null}
              {restoreError ? <p className="text-destructive">{restoreError}</p> : null}
              <div>
                <p className="font-medium text-foreground">Audit</p>
                {preview.audit.length === 0 ? (
                  <p className="text-muted-foreground">No delete or restore audit rows for this lead.</p>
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
