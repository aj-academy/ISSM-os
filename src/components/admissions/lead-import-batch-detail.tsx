"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LeadImportDeleteDialog } from "@/components/admissions/lead-import-delete-dialog";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsPageHeader,
  AdmissionsProgressLoader,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import {
  confirmLeadImportAction,
  continueLeadImportAction,
  discardLeadImportOptionalFieldsAction,
  type AdmissionsLeadImportActionResult,
} from "@/server/actions/admissions-lead-import";
import { isLeadImportSingleNameLast } from "@/lib/admissions/lead-import-validation";
import {
  resumeStaleImportBatchAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import {
  ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGY_LABELS,
  ADMISSION_LEAD_IMPORT_PAGE_SIZES,
  admissionLeadSourceLabel,
  type AdmissionLeadImportAssignmentStrategy,
  type AdmissionLeadImportBatch,
  type AdmissionLeadImportPage,
  type AdmissionLeadImportRow,
} from "@/types/admissions";
import { cn } from "@/lib/utils";

const BASE = "/admissions/imports";

type RowFilter = "ALL" | "READY" | "EXISTING" | "NEEDS_REVIEW" | "INVALID" | "IMPORTED";

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDisplayDateTime(date);
}

function shortId(id: string | null) {
  if (!id) return "—";
  return id.slice(0, 8);
}

function toneForRowStatus(status: AdmissionLeadImportRow["status"]) {
  switch (status) {
    case "VALID":
    case "ACCEPTED":
      return "success" as const;
    case "DUPLICATE":
    case "NEEDS_REVIEW":
      return "warning" as const;
    case "INVALID":
    case "SKIPPED":
      return "danger" as const;
    default:
      return "neutral" as const;
  }
}

function displayRowStatus(status: AdmissionLeadImportRow["status"]) {
  switch (status) {
    case "VALID":
      return "READY";
    case "DUPLICATE":
      return "EXISTING LEAD";
    case "NEEDS_REVIEW":
      return "NEEDS REVIEW";
    case "INVALID":
      return "INVALID";
    case "ACCEPTED":
      return "IMPORTED";
    case "SKIPPED":
      return "SKIPPED";
    default:
      return status;
  }
}

function toneForBatchStatus(status: AdmissionLeadImportBatch["status"]) {
  switch (status) {
    case "COMPLETED":
      return "success" as const;
    case "PREVIEWED":
    case "IMPORTING":
      return "info" as const;
    case "PARTIAL":
      return "warning" as const;
    case "FAILED":
    case "CANCELLED":
      return "danger" as const;
    default:
      return "neutral" as const;
  }
}

function rowLabel(row: AdmissionLeadImportRow) {
  const payload = row.sanitized_payload ?? {};
  const normalized = row.normalized_payload ?? {};
  const studentName = payload.student_name ?? payload.name ?? "";
  const firstName = normalized.firstName ?? payload.first_name ?? "";
  const lastName = normalized.lastName ?? payload.last_name ?? "";
  const lastPart = isLeadImportSingleNameLast(lastName) ? "" : lastName;
  const name =
    studentName.trim() ||
    [firstName, lastPart].map((part) => part.trim()).filter(Boolean).join(" ");
  const mobile = normalized.mobile ?? payload.mobile ?? payload.mobile_number ?? "";
  if (name && mobile) return `${name} · ${mobile}`;
  return name || mobile || `Row ${row.row_number}`;
}

function counsellorLabel(
  row: AdmissionLeadImportRow,
  staffNamesById: Record<string, string>,
) {
  const normalized = row.normalized_payload ?? {};
  if (normalized.counsellorUserId) {
    const name = staffNamesById[normalized.counsellorUserId];
    return name ? `${name} ✓` : "Matched counsellor";
  }
  const unresolvedEmail = normalized.unresolved?.counsellorEmail;
  if (unresolvedEmail) return `Unresolved — ${unresolvedEmail}`;
  return "Unassigned";
}

function rowReason(row: AdmissionLeadImportRow) {
  if (row.status === "INVALID" || row.status === "NEEDS_REVIEW" || row.status === "SKIPPED") {
    return row.validation_reason ?? "—";
  }
  if (row.status === "DUPLICATE") return row.match_reason ?? "—";
  return "—";
}

function matchesFilter(row: AdmissionLeadImportRow, filter: RowFilter) {
  switch (filter) {
    case "READY":
      return row.status === "VALID";
    case "EXISTING":
      return row.status === "DUPLICATE";
    case "NEEDS_REVIEW":
      return row.status === "NEEDS_REVIEW";
    case "INVALID":
      return row.status === "INVALID" || row.status === "SKIPPED";
    case "IMPORTED":
      return row.status === "ACCEPTED";
    default:
      return true;
  }
}

function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function AdmissionsLeadImportBatchDetail({
  detail,
  staffNamesById,
  canManageLeadOps,
  canDeleteHistory,
  roleLabel,
}: {
  detail: AdmissionLeadImportPage;
  staffNamesById: Record<string, string>;
  canManageLeadOps: boolean;
  canDeleteHistory: boolean;
  roleLabel: string;
}) {
  const { batch, rows, counts, page, pageSize, totalPages } = detail;
  const router = useRouter();
  const { report } = useGuardedMutation();
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportPending, setExportPending] = useState(false);
  const [rowFilter, setRowFilter] = useState<RowFilter>("ALL");

  const [confirmResult, confirmAction, confirmPending] = useActionState(
    async (_prev: AdmissionsLeadImportActionResult | null, formData: FormData) => {
      const result = await confirmLeadImportAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(confirmResult);

  const [discardResult, discardAction, discardPending] = useActionState(
    async (_prev: AdmissionsLeadImportActionResult | null, formData: FormData) => {
      const result = await discardLeadImportOptionalFieldsAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(discardResult);

  const [continueResult, continueAction, continuePending] = useActionState(
    async (_prev: AdmissionsLeadImportActionResult | null, formData: FormData) => {
      const result = await continueLeadImportAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(continueResult);

  // Auto-advance IMPORTING batches so large files do not wait on manual Continue
  // or a missing/slow cron tick. Lease + row status keep concurrent calls safe.
  const autoAdvanceBusy = useRef(false);
  useEffect(() => {
    if (!canManageLeadOps || batch.status !== "IMPORTING") return;
    let cancelled = false;
    const tick = async () => {
      if (cancelled || autoAdvanceBusy.current || continuePending) return;
      autoAdvanceBusy.current = true;
      try {
        const formData = new FormData();
        formData.set("batchId", batch.id);
        const result = await continueLeadImportAction(formData);
        // Multi-chunk continue already drains ~15s; refresh only on success to cut RSC thrash.
        if (!cancelled && result.ok) router.refresh();
      } finally {
        autoAdvanceBusy.current = false;
      }
    };
    const id = window.setInterval(() => {
      void tick();
    }, 8_000);
    void tick();
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [batch.id, batch.status, canManageLeadOps, continuePending, router]);

  const [resumeResult, resumeAction, resumePending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) => {
      const result = await resumeStaleImportBatchAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(resumeResult);

  async function handleExportInvalid() {
    setExportError(null);
    setExportPending(true);
    try {
      const formData = new FormData();
      formData.set("batchId", batch.id);
      const result = await exportLeadImportRejectedCsvAction(formData);
      if (result.ok) {
        downloadCsv(result.csv, result.filename);
      } else {
        setExportError(result.message);
        report(result);
      }
    } finally {
      setExportPending(false);
    }
  }

  async function handleExportDuplicates() {
    setExportError(null);
    setExportPending(true);
    try {
      const formData = new FormData();
      formData.set("batchId", batch.id);
      const result = await exportLeadImportDuplicateCsvAction(formData);
      if (result.ok) {
        downloadCsv(result.csv, result.filename);
      } else {
        setExportError(result.message);
        report(result);
      }
    } finally {
      setExportPending(false);
    }
  }

  const validRows = rows.filter((row) => row.status === "VALID" || row.status === "ACCEPTED");
  const duplicateRows = rows.filter((row) => row.status === "DUPLICATE");
  const needsReviewRows = rows.filter((row) => row.status === "NEEDS_REVIEW");
  const invalidRows = rows.filter((row) => row.status === "INVALID" || row.status === "SKIPPED");
  const acceptedRows = rows.filter((row) => row.status === "ACCEPTED");
  const readyOnlyRows = rows.filter((row) => row.status === "VALID");
  const assignedCreatedCount = acceptedRows.filter((row) => Boolean(row.assigned_to_user_id)).length;
  const readyCount = batch.status === "PREVIEWED" ? readyOnlyRows.length : batch.valid_rows;
  // Duplicate-only files still need IMPORTING so preview-DUPLICATE attribution runs.
  const canConfirm =
    batch.status === "PREVIEWED" &&
    needsReviewRows.length === 0 &&
    (readyCount > 0 || duplicateRows.length > 0);
  const mappingMeta =
    batch.column_mapping && typeof batch.column_mapping === "object"
      ? (batch.column_mapping.__importAssignment as
          | { assignmentStrategy?: string; fixedAssigneeUserId?: string | null }
          | undefined)
      : undefined;
  const strategy = (batch.assignment_strategy ??
    mappingMeta?.assignmentStrategy ??
    "UNASSIGNED") as AdmissionLeadImportAssignmentStrategy;
  const fixedAssigneeId = batch.fixed_assignee_user_id ?? mappingMeta?.fixedAssigneeUserId ?? null;
  const assignmentLabel =
    strategy === "FIXED_STAFF"
      ? staffNamesById[fixedAssigneeId ?? ""] ?? "Selected staff member"
      : ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGY_LABELS[strategy];
  const sourceLabel = batch.fixed_source
    ? admissionLeadSourceLabel(batch.fixed_source)
    : "From spreadsheet";

  const filteredRows = useMemo(
    () => rows.filter((row) => matchesFilter(row, rowFilter)),
    [rows, rowFilter],
  );

  const filterTabs: Array<{ key: RowFilter; label: string; count: number }> = [
    { key: "ALL", label: "All", count: rows.length },
    { key: "READY", label: "Ready", count: readyOnlyRows.length },
    { key: "EXISTING", label: "Existing", count: duplicateRows.length },
    { key: "NEEDS_REVIEW", label: "Needs review", count: needsReviewRows.length },
    { key: "INVALID", label: "Invalid", count: invalidRows.length },
    { key: "IMPORTED", label: "Imported", count: acceptedRows.length },
  ];

  const progressPct =
    batch.valid_rows > 0
      ? Math.min(100, Math.round((batch.processed_rows / Math.max(1, batch.valid_rows)) * 100))
      : undefined;

  return (
    <div className="space-y-5">
      <AdmissionsPageHeader
        title={batch.source_filename}
        description={`Uploaded ${formatDateTime(batch.uploaded_at)}${
          batch.uploaded_by ? ` by ${staffNamesById[batch.uploaded_by] ?? shortId(batch.uploaded_by)}` : ""
        }`}
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <AdmissionsStatusBadge label={batch.status} tone={toneForBatchStatus(batch.status)} />
            <span>{roleLabel}</span>
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href={BASE}>Back to imports</Link>
            </Button>
            {canDeleteHistory && batch.status !== "IMPORTING" ? (
              <Button type="button" variant="destructive" size="sm" onClick={() => setDeleting(true)}>Delete</Button>
            ) : null}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <AdmissionsStatCard
          label="Ready"
          value={String(readyCount)}
          hint={`${counts.total} staged`}
          tone="success"
        />
        <AdmissionsStatCard
          label="Duplicates"
          value={String(duplicates)}
          hint={`${counts.matchedExisting} matched existing leads`}
          tone="warning"
        />
        <AdmissionsStatCard
          label="Needs review"
          value={String(needsReview)}
          hint="Optional fields unresolved"
          tone="warning"
        />
        <AdmissionsStatCard
          label="Invalid"
          value={String(invalid)}
          hint="Blocking errors only"
          tone="danger"
        />
        <AdmissionsStatCard
          label="Created"
          value={String(accepted)}
          hint={batch.status === "COMPLETED" || batch.status === "PARTIAL" ? "Import result" : "After confirm"}
          tone="brand"
        />
      </div>

      {batch.status === "COMPLETED" || batch.status === "PARTIAL" ? (
        <AdmissionsSectionCard
          title="Import completed"
          description={`${accepted} created · ${assignedCreatedCount} assigned · ${duplicates} skipped duplicates · ${invalidExportCount} failed/invalid`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href="/admissions/leads">View Imported Leads</Link>
              </Button>
              {invalidExportCount > 0 ? (
                <Button asChild size="sm" variant="outline">
                  <a href={`${batchUrl}/export?kind=invalid`}>Download Error Rows</a>
                </Button>
              ) : null}
              <Button asChild size="sm" variant="outline">
                <Link href={BASE}>Import Another File</Link>
              </Button>
            </div>
          }
        >
          <dl className="m-0 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Created</dt>
              <dd className="m-0 font-semibold">{accepted}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Assigned</dt>
              <dd className="m-0 font-semibold">
                {strategy === "UNASSIGNED"
                  ? "0 (left unassigned)"
                  : strategy === "FIXED_STAFF"
                    ? `${assignedCreatedCount} to ${assignmentLabel}`
                    : `${assignedCreatedCount} from counsellor column`}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Duplicates skipped
              </dt>
              <dd className="m-0">{duplicates}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Failed</dt>
              <dd className="m-0">{invalidExportCount}</dd>
            </div>
          </dl>
          <p className="m-0 mt-3 text-sm text-[var(--issm-muted)]">
            Duplicates were not overwritten. Owners, status, and history on existing leads were left unchanged.
          </p>
        </AdmissionsSectionCard>
      ) : null}

      {batch.status === "PREVIEWED" ? (
        <AdmissionsSectionCard
          title={onlyExisting ? "Preview complete" : canConfirm ? "Ready to import" : "Resolve issues to continue"}
          description={
            onlyExisting ? "All rows match existing leads. No new leads to import."
              : readyCount > 0 ? `${readyCount} ready · ${duplicates} duplicate · ${needsReview} need review · ${invalid} invalid`
              : needsReview > 0
                ? "Optional fields need mapping, or import without them."
                : "No rows are ready. Fix blocking errors (Name / Mobile) and re-upload."
          }
        >
          <dl className="m-0 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Ready</dt>
              <dd className="m-0 font-semibold">{readyCount}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Duplicates
              </dt>
              <dd className="m-0">{duplicates}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Needs review
              </dt>
              <dd className="m-0">{needsReview}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Invalid</dt>
              <dd className="m-0">{invalid}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Source</dt>
              <dd className="m-0 font-semibold">{sourceLabel} / defaults</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Assignment</dt>
              <dd className="m-0 font-semibold">{assignmentLabel}</dd>
            </div>
          </dl>
          <p className="m-0 mt-3 text-xs text-[var(--issm-muted)]">
            Mandatory fields: Name + Mobile. Programme, Offering, Source, Counsellor and Email are optional.
          </p>
        </AdmissionsSectionCard>
      ) : null}

      <AdmissionsSectionCard
        title={batch.status === "PREVIEWED" ? "Confirm import" : "Import progress"}
          description={
          batch.status === "PREVIEWED"
            ? canConfirm
              ? readyCount > 0
                ? `Import ${readyCount} ready leads. Assignment: ${assignmentLabel}. Existing (${batch.duplicate_rows}) stay linked; invalid rows are excluded.`
                : `Record ${duplicateRows.length} existing duplicate lead(s) into Duplicate Inbox. No new leads will be created.`
              : needsReviewRows.length > 0
                ? "Resolve optional warnings first, or import without optional fields."
                : "Resolve Issues to Continue"
            : "Only READY rows create leads. Existing duplicates are attributed; invalid rows are skipped and can be exported below."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {invalidExportCount > 0 ? (
              <Button asChild size="sm" variant="outline">
                <a href={`${batchUrl}/export?kind=invalid`}>Download Invalid Rows ({invalidExportCount})</a>
              </Button>
            ) : null}
            {duplicates > 0 ? (
              <Button asChild size="sm" variant="outline">
                <a href={`${batchUrl}/export?kind=duplicates`}>Download Duplicate Rows ({duplicates})</a>
              </Button>
            ) : null}
            {canManageLeadOps && batch.status === "PREVIEWED" && needsReview > 0 ? (
              <form data-issm-confirm="save" action={discardAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" variant="outline" disabled={discardPending}>
                  {discardPending
                    ? "Updating…"
                    : `Import without optional fields (${needsReview})`}
                </Button>
              </form>
            ) : null}
            {canManageLeadOps && batch.status === "PREVIEWED" && !onlyExisting ? (
              <form data-issm-confirm="save" action={confirmAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" disabled={confirmPending || !canConfirm}>
                  {confirmPending
                    ? "Importing…"
                    : canConfirm
                      ? readyCount > 0
                        ? `Import ${readyCount} Leads`
                        : `Record ${duplicateRows.length} Duplicates`
                      : "Resolve Issues to Continue"}
                </Button>
              </form>
            ) : null}
            {canManageLeadOps && batch.status === "IMPORTING" ? (
              <form action={continueAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button
                  type="submit"
                  disabled={continuePending}
                  loading={continuePending}
                  loadingLabel="Importing…"
                >
                  Continue import
                </Button>
              </form>
            ) : null}
            {canManageLeadOps &&
            batch.status === "FAILED" &&
            batch.failure_message === "STALE_IMPORTING" ? (
              <form data-issm-confirm="save" action={resumeAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" disabled={resumePending} loading={resumePending} loadingLabel="Resuming…">
                  Resume stale import
                </Button>
              </form>
            ) : null}
          </div>
        }
      >
        {exportError ? (
          <p className="mb-2 text-sm text-[var(--issm-danger)]" role="alert">
            {exportError}
          </p>
        ) : null}
        {confirmResult && !confirmResult.ok ? (
          <p className="mb-2 text-sm text-[var(--issm-danger)]" role="alert">
            {confirmResult.message}
          </p>
        ) : null}
        {confirmResult && confirmResult.ok ? (
          <p className="mb-2 text-sm text-[var(--issm-green)]">{confirmResult.message}</p>
        ) : null}
        {discardResult ? (
          <p
            className={`mb-2 text-sm ${discardResult.ok ? "text-[var(--issm-green)]" : "text-[var(--issm-danger)]"}`}
            role={discardResult.ok ? "status" : "alert"}
          >
            {discardResult.message}
          </p>
        ) : null}
        {continueResult && !continueResult.ok ? (
          <p className="mb-2 text-sm text-[var(--issm-danger)]" role="alert">
            {continueResult.message}
          </p>
        ) : null}
        {continueResult?.ok ? (
          <p className="mb-2 text-sm text-[var(--issm-green)]" role="status">
            {continueResult.message}
          </p>
        ) : null}
        {resumeResult && !resumeResult.ok ? (
          <p className="mb-2 text-sm text-[var(--issm-danger)]" role="alert">
            {resumeResult.message}
          </p>
        ) : null}
        {resumeResult && resumeResult.ok ? (
          <p className="mb-2 text-sm text-[var(--issm-green)]">{resumeResult.message}</p>
        ) : null}
        {batch.status === "IMPORTING" || confirmPending || continuePending ? (
          <AdmissionsProgressLoader
            label={
              batch.status === "IMPORTING"
                ? "Importing leads…"
                : confirmPending
                  ? "Starting import…"
                  : "Advancing import…"
            }
            value={progressPct}
            detail={
              batch.valid_rows > 0
                ? `${batch.processed_rows} of ${batch.valid_rows} valid rows processed${
                    batch.failed_rows > 0 ? ` · ${batch.failed_rows} failed` : ""
                  }. Auto-advances every few seconds; use Continue import to push the next chunk.`
                : "Preparing realtime progress from the import batch…"
            }
            className="py-4"
          />
        ) : null}
        {batch.status === "PARTIAL" ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Import finished with {accepted} leads created and {failed} rows failed. Failed
            rows are listed below and can be downloaded.
          </p>
        ) : null}
        {batch.status !== "PREVIEWED" &&
        batch.status !== "COMPLETED" &&
        batch.status !== "IMPORTING" &&
        batch.status !== "PARTIAL" &&
        !(batch.status === "FAILED" && batch.failure_message === "STALE_IMPORTING") ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Batch status is {batch.status.toLowerCase()}. No further action available.
          </p>
        ) : null}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        title="Row-level results"
        description={`${readyCount} ready · ${duplicates} duplicate · ${needsReview} need review · ${invalid} invalid · ${failed} failed`}
      >
        <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter import rows">
          {filterTabs.map((tab) => {
            const active = rowFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRowFilter(tab.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition",
                  active
                    ? "border-[var(--issm-navy)] bg-[var(--issm-navy)] text-white"
                    : "border-[var(--issm-line)] bg-[var(--issm-surface)] text-[var(--issm-muted)] hover:border-[var(--issm-navy)]/30 hover:text-[var(--issm-ink)]",
                )}
              >
                {tab.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                    active ? "bg-white/20 text-white" : "bg-[var(--issm-bg)] text-[var(--issm-muted)]",
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {rows.length === 0 ? (
          <AdmissionsEmptyState title="No rows found for this batch" />
        ) : filteredRows.length === 0 ? (
          <AdmissionsEmptyState
            title="No rows in this filter"
            description="Choose another status tab to review import rows."
          />
        ) : (
          <AdmissionsDataTable
            stickyHeader
            cards={filteredRows.map((row) => (
              <li
                key={`card-${row.id}`}
                className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 shadow-[var(--issm-shadow-soft)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                      Row {row.row_number}
                    </p>
                    <p className="m-0 mt-1 text-[13px] font-semibold text-[var(--issm-ink)]">
                      {rowLabel(row)}
                    </p>
                    <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
                      Counsellor: {counsellorLabel(row, staffNamesById)}
                    </p>
                  </div>
                  <AdmissionsStatusBadge
                    label={displayRowStatus(row.status)}
                    tone={toneForRowStatus(row.status)}
                  />
                </div>
                <p className="m-0 mt-2 text-[12px] text-[var(--issm-muted)]">{rowReason(row)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {row.status === "DUPLICATE" && row.existing_lead_id ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/admissions/leads/${row.existing_lead_id}`}>Open Existing Lead</Link>
                    </Button>
                  ) : null}
                  {row.created_lead_id && row.status !== "DUPLICATE" ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/admissions/leads/${row.created_lead_id}`}>View created lead</Link>
                    </Button>
                  ) : null}
                  <span className="inline-flex items-center text-[11px] text-[var(--issm-muted)]">
                    Assigned:{" "}
                    {row.assigned_to_user_id
                      ? staffNamesById[row.assigned_to_user_id] ?? shortId(row.assigned_to_user_id)
                      : "Unassigned"}
                  </span>
                </div>
              </li>
            ))}
          >
            <thead>
              <tr>
                <th>Row</th>
                <th>Name / Mobile</th>
                <th>Counsellor</th>
                <th>Status</th>
                <th>Reason</th>
                <th>Lead</th>
                <th>Assigned To</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row) => (
                <tr key={row.id}>
                  <td className="font-mono text-xs">{row.row_number}</td>
                  <td>{rowLabel(row)}</td>
                  <td className="text-xs">{counsellorLabel(row, staffNamesById)}</td>
                  <td>
                    <AdmissionsStatusBadge
                      label={displayRowStatus(row.status)}
                      tone={toneForRowStatus(row.status)}
                    />
                  </td>
                  <td className="text-xs text-[var(--issm-muted)]">{rowReason(row)}</td>
                  <td>
                    {row.status === "DUPLICATE" && row.existing_lead_id ? (
                      <Link
                        className="text-[var(--issm-blue)] underline"
                        href={`/admissions/leads/${row.existing_lead_id}`}
                      >
                        Open Existing Lead
                      </Link>
                    ) : row.created_lead_id ? (
                      <Link
                        className="text-[var(--issm-blue)] underline"
                        href={`/admissions/leads/${row.created_lead_id}`}
                      >
                        View created lead
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    {row.assigned_to_user_id
                      ? staffNamesById[row.assigned_to_user_id] ?? shortId(row.assigned_to_user_id)
                      : "Unassigned"}
                  </td>
                </tr>
              ))}
            </tbody>
          </AdmissionsDataTable>
        )}
      </AdmissionsSectionCard>
      {canDeleteHistory && deleting ? (
        <LeadImportDeleteDialog
          batchIds={[batch.id]}
          onClose={() => setDeleting(false)}
          onDeleted={() => router.replace(BASE)}
        />
      ) : null}
    </div>
  );
}
