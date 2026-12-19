"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useRef, useState } from "react";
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

const BASE = "/admissions/imports";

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

export function AdmissionsLeadImportBatchDetail({
  detail,
  staffNamesById,
  canManageLeadOps,
  canBulkImportLeads = false,
  canDeleteHistory,
  roleLabel,
}: {
  detail: AdmissionLeadImportPage;
  staffNamesById: Record<string, string>;
  canManageLeadOps: boolean;
  /** Lead Ops or scoped bulk_lead_import capability — required to confirm / continue. */
  canBulkImportLeads?: boolean;
  canDeleteHistory: boolean;
  roleLabel: string;
}) {
  const canRunImportActions = canBulkImportLeads || canManageLeadOps;
  const { batch, rows, counts, page, pageSize, totalPages } = detail;
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const batchUrl = `${BASE}/${batch.id}`;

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
      // Always refresh — continue is idempotent (completed batches return ok).
      router.refresh();
      return result;
    },
    null,
  );
  // Only toast failures; progress is shown on the page (avoid noisy success toasts).
  useActionResultToast(continueResult?.ok === false ? continueResult : null);

  // Auto-advance IMPORTING batches with serialized scheduling and backoff so active
  // imports do not flood the server with overlapping continue/refresh requests.
  const autoAdvanceBusy = useRef(false);
  const continuePendingRef = useRef(continuePending);
  useEffect(() => {
    continuePendingRef.current = continuePending;
  }, [continuePending]);

  useEffect(() => {
    if (!canRunImportActions || batch.status !== "IMPORTING") return;
    let cancelled = false;
    let timerId: number | null = null;
    let consecutiveFailures = 0;

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        timerId = null;
        void tick();
      }, delayMs);
    };

    const tick = async () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        scheduleNext(10_000);
        return;
      }
      if (autoAdvanceBusy.current || continuePendingRef.current) {
        scheduleNext(4_000);
        return;
      }
      autoAdvanceBusy.current = true;
      let ok = false;
      try {
        const formData = new FormData();
        formData.set("batchId", batch.id);
        const result = await continueLeadImportAction(formData);
        ok = result.ok;
        if (!cancelled && ok) {
          consecutiveFailures = 0;
          router.refresh();
        } else {
          consecutiveFailures += 1;
        }
      } catch {
        consecutiveFailures += 1;
      } finally {
        autoAdvanceBusy.current = false;
        if (!cancelled) {
          const backoffMs = ok
            ? 4_000
            : Math.min(30_000, 8_000 * Math.pow(2, Math.max(0, consecutiveFailures - 1)));
          scheduleNext(backoffMs);
        }
      }
    };

    const handleVisibility = () => {
      if (!cancelled && document.visibilityState === "visible" && !autoAdvanceBusy.current) {
        scheduleNext(1_500);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    scheduleNext(1_500);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [batch.id, batch.status, canRunImportActions, router]);

  const [resumeResult, resumeAction, resumePending] = useActionState(
    async (_prev: AdmissionsCommunicationsActionResult | null, formData: FormData) => {
      const result = await resumeStaleImportBatchAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(resumeResult);

  const {
    ready: readyCount,
    duplicates,
    needsReview,
    invalid,
    failed,
    accepted,
    processed,
    assigned: assignedCreatedCount,
  } = counts;
  const processableCount = readyCount + processed;
  const invalidExportCount = invalid + failed;
  const onlyExisting = counts.total > 0 && counts.matchedExisting === counts.total;
  // Duplicate-only files still confirm so Duplicate Inbox attribution can run.
  const canConfirm =
    batch.status === "PREVIEWED" &&
    needsReview === 0 &&
    (readyCount > 0 || duplicates > 0);
  const mappingMeta =
    batch.column_mapping && typeof batch.column_mapping === "object"
      ? (batch.column_mapping.__importAssignment as
          | { assignmentStrategy?: string; fixedAssigneeUserId?: string | null }
          | undefined)
      : undefined;
  const strategy = (batch.assignment_strategy ??
    mappingMeta?.assignmentStrategy ??
    "COUNSELLOR_COLUMN") as AdmissionLeadImportAssignmentStrategy;
  const fixedAssigneeId = batch.fixed_assignee_user_id ?? mappingMeta?.fixedAssigneeUserId ?? null;
  const assignmentLabel =
    strategy === "FIXED_STAFF"
      ? staffNamesById[fixedAssigneeId ?? ""] ?? "Selected staff member"
      : ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGY_LABELS[strategy];
  const sourceLabel = batch.fixed_source
    ? admissionLeadSourceLabel(batch.fixed_source)
    : "From spreadsheet";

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

      {batch.status === "PREVIEWED" && duplicates > 0 ? (
        <AdmissionsSectionCard
          title="Duplicates found"
          description={`${duplicates} row(s) match existing CRM leads. Confirming records them in Duplicate Inbox and notifies Admin plus the current lead owner. Existing leads are not overwritten.`}
          actions={
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/duplicates">Open Duplicate Inbox</Link>
            </Button>
          }
        >
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            Use <strong className="text-[var(--issm-ink)]">Import</strong> below to push ready rows into Lead Desk and record these duplicates.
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
        title={
          onlyExisting && readyCount === 0 && batch.status === "PREVIEWED"
            ? "Record duplicates"
            : batch.status === "PREVIEWED"
              ? "Confirm import"
              : "Import progress"
        }
        description={
          batch.status === "PREVIEWED"
            ? canConfirm
              ? readyCount > 0
                ? `Import ${readyCount} ready leads. Assignment: ${assignmentLabel}. Existing (${duplicates}) stay linked; invalid rows are excluded.`
                : `Record ${duplicates} existing duplicate lead(s) into Duplicate Inbox. No new leads will be created.`
              : needsReview > 0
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
            {canRunImportActions && batch.status === "PREVIEWED" && needsReview > 0 ? (
              <form data-issm-confirm="save" action={discardAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" variant="outline" disabled={discardPending}>
                  {discardPending
                    ? "Updating…"
                    : `Import without optional fields (${needsReview})`}
                </Button>
              </form>
            ) : null}
            {canRunImportActions && batch.status === "PREVIEWED" ? (
              <form data-issm-confirm="save" action={confirmAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" disabled={confirmPending || !canConfirm}>
                  {confirmPending
                    ? "Importing…"
                    : canConfirm
                      ? readyCount > 0
                        ? `Import ${readyCount} Leads`
                        : `Record ${duplicates} Duplicates`
                      : "Resolve Issues to Continue"}
                </Button>
              </form>
            ) : null}
            {canRunImportActions && batch.status === "IMPORTING" ? (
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
            {canRunImportActions &&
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
        {confirmResult && !confirmResult.ok ? (
          <p className="mb-2 text-sm text-red-700" role="alert">
            {confirmResult.message}
          </p>
        ) : null}
        {confirmResult && confirmResult.ok ? (
          <p className="mb-2 text-sm text-[var(--issm-green)]">{confirmResult.message}</p>
        ) : null}
        {discardResult ? (
          <p
            className={`mb-2 text-sm ${discardResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}
            role={discardResult.ok ? "status" : "alert"}
          >
            {discardResult.message}
          </p>
        ) : null}
        {continueResult ? (
          <p
            className={`mb-2 text-sm ${continueResult.ok ? "text-[var(--issm-green)]" : "text-red-700"}`}
            role={continueResult.ok ? "status" : "alert"}
          >
            {continueResult.message}
          </p>
        ) : null}
        {resumeResult && !resumeResult.ok ? (
          <p className="mb-2 text-sm text-red-700" role="alert">
            {resumeResult.message}
          </p>
        ) : null}
        {resumeResult && resumeResult.ok ? (
          <p className="mb-2 text-sm text-[var(--issm-green)]">{resumeResult.message}</p>
        ) : null}
        {batch.status === "IMPORTING" || confirmPending || continuePending ? (
          <div className="space-y-2">
            <AdmissionsProgressLoader
              label={
                batch.status === "IMPORTING"
                  ? "Importing leads…"
                  : confirmPending
                    ? "Starting import…"
                    : "Advancing import…"
              }
              value={
                processableCount > 0
                  ? Math.round((processed / processableCount) * 100)
                  : undefined
              }
              detail={
                processableCount > 0
                  ? `${processed} of ${processableCount} valid rows processed${
                      failed > 0 ? ` · ${failed} failed` : ""
                    }. Auto-advances every few seconds; use Continue import to push the next chunk.`
                  : "Preparing realtime progress from the import batch…"
              }
              className="py-4"
            />
          </div>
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span aria-live="polite">Page {totalPages === 0 ? 0 : page} of {totalPages} · {counts.total} total records</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              Rows per page
              <select
                className={admissionsControlClassName}
                value={pageSize}
                onChange={(event) => router.push(`${batchUrl}?page=1&pageSize=${event.target.value}`, { scroll: false })}
              >
                {ADMISSION_LEAD_IMPORT_PAGE_SIZES.map((size) => <option key={size}>{size}</option>)}
              </select>
            </label>
            {page > 1 ? (
              <Button asChild size="sm" variant="outline">
                <Link scroll={false} prefetch={false} href={`${batchUrl}?page=${page - 1}&pageSize=${pageSize}`}>Previous</Link>
              </Button>
            ) : <Button type="button" size="sm" variant="outline" disabled>Previous</Button>}
            {page < totalPages ? (
              <Button asChild size="sm" variant="outline">
                <Link scroll={false} prefetch={false} href={`${batchUrl}?page=${page + 1}&pageSize=${pageSize}`}>Next</Link>
              </Button>
            ) : <Button type="button" size="sm" variant="outline" disabled>Next</Button>}
          </div>
        </div>
        {rows.length === 0 ? (
          <AdmissionsEmptyState title="No rows found for this batch" />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Row</th>
                <th className="px-2 py-2 font-semibold">Name / Mobile</th>
                <th className="px-2 py-2 font-semibold">Counsellor</th>
                <th className="px-2 py-2 font-semibold">Status</th>
                <th className="px-2 py-2 font-semibold">Reason</th>
                <th className="px-2 py-2 font-semibold">Lead</th>
                <th className="px-2 py-2 font-semibold">Assigned To</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const status = row.status === "SKIPPED" && row.created_lead_id ? "DUPLICATE" : row.status;
                const existingLeadId = status === "DUPLICATE" ? row.existing_lead_id ?? row.created_lead_id : null;
                return (
                  <tr key={row.id} className="border-b border-[var(--issm-line)]">
                    <td className="px-2 py-3 font-mono text-xs">{row.row_number}</td>
                    <td className="px-2 py-3">{rowLabel(row)}</td>
                    <td className="px-2 py-3 text-xs">{counsellorLabel(row, staffNamesById)}</td>
                    <td className="px-2 py-3">
                      <AdmissionsStatusBadge label={displayRowStatus(status)} tone={toneForRowStatus(status)} />
                    </td>
                    <td className="px-2 py-3 text-xs text-[var(--issm-muted)]">
                      {(row.status === "DUPLICATE" ? row.match_reason : row.validation_reason) ?? "—"}
                    </td>
                    <td className="px-2 py-3">
                      {existingLeadId || row.created_lead_id ? (
                        <Link
                          className="text-[var(--issm-blue)] underline"
                          href={`/admissions/leads/${existingLeadId ?? row.created_lead_id}`}
                        >
                          {existingLeadId ? "Open Existing Lead" : "View created lead"}
                        </Link>
                      ) : "—"}
                    </td>
                    <td className="px-2 py-3">
                      {row.assigned_to_user_id
                        ? staffNamesById[row.assigned_to_user_id] ?? shortId(row.assigned_to_user_id)
                        : "Unassigned"}
                    </td>
                  </tr>
                );
              })}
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
