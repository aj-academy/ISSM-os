"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LeadImportStepper } from "@/components/admissions/lead-import-stepper";
import { cn } from "@/lib/utils";
import { LeadImportDeleteDialog } from "@/components/admissions/lead-import-delete-dialog";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsPageHeader,
  AdmissionsProgressLoader,
  AdmissionsSectionCard,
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
  type AdmissionLeadImportRowFilter,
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
      return "DUPLICATE";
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
  const filter = detail.filter ?? "all";
  const filteredTotal = detail.filteredTotal ?? counts.total;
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

  const isPreview = batch.status === "PREVIEWED";
  const isImporting = batch.status === "IMPORTING";
  const isCompleted = batch.status === "COMPLETED" || batch.status === "PARTIAL";
  const stagingFailed = batch.status === "FAILED" && batch.failure_message === "ROW_INSERT_FAILED";
  const canResume = batch.status === "FAILED" && batch.failure_message === "STALE_IMPORTING";
  const optionalCleared = Number(batch.column_mapping?.__optionalWarningsCleared ?? 0);
  const finalising = isImporting && readyCount === 0;
  const batchStatusLabel = isPreview ? "Ready for review" : isImporting ? "Importing" : isCompleted
    ? batch.status === "PARTIAL" || invalidExportCount > 0 ? "Completed with excluded rows" : "Completed"
    : stagingFailed ? "Validation failed" : canResume ? "Import paused" : "Import failed";
  const number = (value: number) => value.toLocaleString("en-IN");
  const rowUrl = (nextFilter: AdmissionLeadImportRowFilter = filter, nextPage = 1, size = pageSize) =>
    `${batchUrl}?filter=${nextFilter}&page=${nextPage}&pageSize=${size}#import-rows`;
  const cards: Array<{ filter: AdmissionLeadImportRowFilter; label: string; value: number; hint: string; color: string }> = isPreview
    ? [
      { filter: "ready", label: "Ready", value: readyCount, hint: "New leads", color: "text-[var(--issm-green)]" },
      { filter: "duplicates", label: "Duplicates", value: duplicates, hint: `${number(counts.matchedExisting)} already in CRM`, color: "text-[var(--issm-blue)]" },
      { filter: "review", label: "Needs review", value: needsReview, hint: "Optional values", color: "text-[var(--issm-amber)]" },
      { filter: "invalid", label: "Invalid", value: invalid, hint: "Name or mobile", color: "text-[var(--issm-danger)]" },
    ]
    : [
      { filter: "imported", label: "Created", value: accepted, hint: `${number(assignedCreatedCount)} assigned`, color: "text-[var(--issm-green)]" },
      { filter: "duplicates", label: "Duplicates", value: duplicates, hint: "No new lead", color: "text-[var(--issm-blue)]" },
      { filter: "invalid", label: "Invalid", value: invalid, hint: "Excluded before import", color: "text-[var(--issm-amber)]" },
      { filter: "failed", label: "Failed", value: failed, hint: "Processing errors", color: "text-[var(--issm-danger)]" },
    ];
  const selectedLabel = filter === "all" ? "All rows" : ({ ready: "Ready", duplicates: "Duplicates", review: "Needs review", invalid: "Invalid", failed: "Failed", imported: "Imported" } as const)[filter];

  return (
    <div className="space-y-4">
      <AdmissionsPageHeader
        title={isPreview ? "Review import" : isImporting ? "Importing leads" : "Import results"}
        description={`${batch.source_filename} · ${number(batch.total_rows)} rows · ${formatDateTime(batch.uploaded_at)}`}
        meta={<div className="flex flex-wrap items-center gap-2"><AdmissionsStatusBadge label={batchStatusLabel} tone={toneForBatchStatus(batch.status)} /><span>{roleLabel}</span></div>}
        actions={<div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><Link href={`${BASE}?view=history`}>Import history</Link></Button>
          {canDeleteHistory && !isImporting ? <Button type="button" variant="outline" size="sm" onClick={() => setDeleting(true)}>Delete batch</Button> : null}
        </div>}
      />
      <LeadImportStepper current={isPreview || stagingFailed ? 4 : 5} />
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cards.map((card) => (
          <Link key={card.filter} href={rowUrl(card.filter)} prefetch={false} aria-current={filter === card.filter ? "true" : undefined}
            className={cn("rounded-xl border bg-[var(--issm-surface)] p-3 transition hover:border-[var(--issm-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-blue)] sm:p-4", filter === card.filter ? "border-[var(--issm-blue)] ring-1 ring-[var(--issm-blue)]" : "border-[var(--issm-line)]")}>
            <p className="m-0 text-xs font-medium text-[var(--issm-muted)]">{card.label}</p>
            <p className={cn("m-0 mt-1 text-2xl font-bold tabular-nums", card.color)}>{number(card.value)}</p>
            <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">{card.hint}</p>
          </Link>
        ))}
      </div>

      <AdmissionsSectionCard
        title={isPreview ? (needsReview > 0 ? "Optional values need review" : canConfirm ? "Confirm import" : "No leads ready to import") : isImporting ? "Import in progress" : isCompleted ? "Import complete" : stagingFailed ? "File could not be validated" : canResume ? "Import paused" : "Import unsuccessful"}
        description={isPreview
          ? needsReview > 0
            ? `${number(needsReview)} rows have optional values that could not be matched. Clear only those values, then confirm. No leads have been created.`
            : canConfirm
              ? readyCount > 0
                ? `${number(readyCount)} new leads will be created. ${number(duplicates)} duplicates and ${number(invalid)} invalid rows will not create new leads.`
                : `No new leads will be created. Record ${number(duplicates)} duplicate rows.`
              : "Correct the missing names or mobile numbers in your spreadsheet and upload again."
          : isImporting
            ? "New leads are being saved. Progress updates automatically while this page is open."
            : isCompleted
              ? `${number(accepted)} new leads created. Existing leads and their assignments were retained.`
              : stagingFailed ? "No leads were created. Upload the spreadsheet again to start a fresh preview."
                : canResume ? "Resume this batch without re-importing records that already succeeded." : "Review the failed rows before retrying. Do not re-upload successful rows."}
        actions={<div className="flex flex-wrap items-center gap-2">
          {isPreview && needsReview > 0 && canRunImportActions ? (
            <form data-issm-confirm="save" action={discardAction}>
              <input type="hidden" name="batchId" value={batch.id} />
              <Button type="submit" disabled={discardPending || confirmPending} loading={discardPending} loadingLabel="Clearing optional values…">Clear unresolved values ({number(needsReview)})</Button>
            </form>
          ) : null}
          {isPreview && needsReview === 0 && canConfirm && canRunImportActions ? (
            <form data-issm-confirm="save" action={confirmAction}>
              <input type="hidden" name="batchId" value={batch.id} />
              <Button type="submit" disabled={confirmPending || discardPending} loading={confirmPending} loadingLabel="Starting import…">
                {readyCount > 0 ? `Import ${number(readyCount)} leads` : `Record ${number(duplicates)} duplicates`}
              </Button>
            </form>
          ) : null}
          {isImporting && canRunImportActions ? (
            <form action={continueAction}>
              <input type="hidden" name="batchId" value={batch.id} />
              <Button type="submit" variant="outline" disabled={continuePending} loading={continuePending} loadingLabel="Processing…">Continue import</Button>
            </form>
          ) : null}
          {canResume && canRunImportActions ? (
            <form data-issm-confirm="save" action={resumeAction}>
              <input type="hidden" name="batchId" value={batch.id} />
              <Button type="submit" disabled={resumePending} loading={resumePending} loadingLabel="Resuming…">Resume import</Button>
            </form>
          ) : null}
          {isCompleted && accepted > 0 ? <Button asChild><Link href={rowUrl("imported")}>View imported leads</Link></Button> : null}
          {(!isImporting && !canResume && !isPreview) || (isPreview && !canConfirm && needsReview === 0) ? <Button asChild variant={accepted > 0 ? "outline" : "default"}><Link href={BASE}>{stagingFailed ? "Upload again" : "New import"}</Link></Button> : null}
        </div>}
      >
        {isPreview ? (
          <div className="space-y-3">
            <div className="grid gap-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3 text-sm sm:grid-cols-2">
              <div><span className="text-[var(--issm-muted)]">Source: </span><strong>{sourceLabel}</strong></div>
              <div><span className="text-[var(--issm-muted)]">Assignment: </span><strong>{assignmentLabel}</strong></div>
            </div>
            {optionalCleared > 0 ? <p className="m-0 text-sm text-[var(--issm-muted)]">{number(optionalCleared)} ready rows had invalid optional values cleared according to your import settings.</p> : null}
            {needsReview > 0 ? <p className="m-0 text-sm text-[var(--issm-muted)]">Valid names, mobile numbers and matched optional information are retained. To correct unmatched values instead, update the spreadsheet and start a new preview.</p> : null}
            {duplicates > 0 ? <p className="m-0 text-sm text-[var(--issm-muted)]">{number(counts.matchedExisting)} rows match existing CRM leads; {number(duplicates - counts.matchedExisting)} are repeats within the file. Confirming records existing matches in Duplicate Inbox. No existing lead is overwritten.</p> : null}
          </div>
        ) : null}
        {confirmResult && !confirmResult.ok ? <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">{confirmResult.message}</p> : null}
        {discardResult && !discardResult.ok ? <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">{discardResult.message}</p> : null}
        {continueResult && !continueResult.ok ? <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">{continueResult.message}</p> : null}
        {resumeResult && !resumeResult.ok ? <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">{resumeResult.message}</p> : null}
        {isImporting || confirmPending || continuePending ? (
          <AdmissionsProgressLoader
            label={finalising ? "Finalising import and duplicate records…" : isImporting ? "Creating leads…" : "Starting import…"}
            value={!finalising && processableCount > 0 ? Math.round((processed / processableCount) * 100) : undefined}
            detail={finalising ? `${number(accepted)} leads created. Final checks are still running.` : processableCount > 0 ? `${number(processed)} of ${number(processableCount)} eligible rows processed.` : "Import queued."}
            className="py-4"
          />
        ) : null}
        {(invalidExportCount > 0 || duplicates > 0 || needsReview > 0) ? (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--issm-line)] pt-3">
            {invalidExportCount > 0 ? <Button asChild size="sm" variant="outline"><a href={`${batchUrl}/export?kind=invalid`}>Download error rows ({number(invalidExportCount)})</a></Button> : null}
            {duplicates > 0 ? <Button asChild size="sm" variant="outline"><a href={`${batchUrl}/export?kind=duplicates`}>Download duplicate rows ({number(duplicates)})</a></Button> : null}
            {needsReview > 0 ? <Button asChild size="sm" variant="outline"><a href={`${batchUrl}/export?kind=review`}>Download review rows ({number(needsReview)})</a></Button> : null}
          </div>
        ) : null}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard
        id="import-rows"
        title={selectedLabel}
        description={`${number(filteredTotal)} records · Click a summary above to filter the full batch.`}
        actions={filter !== "all" ? <Button asChild size="sm" variant="outline"><Link href={rowUrl("all")} prefetch={false}>Show all rows</Link></Button> : undefined}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span aria-live="polite">Page {totalPages === 0 ? 0 : page} of {totalPages} · {filteredTotal} filtered records</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              Rows per page
              <select
                className={admissionsControlClassName}
                value={pageSize}
                onChange={(event) => router.push(rowUrl(filter, 1, Number(event.target.value) as typeof pageSize), { scroll: false })}
              >
                {ADMISSION_LEAD_IMPORT_PAGE_SIZES.map((size) => <option key={size}>{size}</option>)}
              </select>
            </label>
            {page > 1 ? (
              <Button asChild size="sm" variant="outline">
                <Link scroll={false} prefetch={false} href={rowUrl(filter, page - 1)}>Previous</Link>
              </Button>
            ) : <Button type="button" size="sm" variant="outline" disabled>Previous</Button>}
            {page < totalPages ? (
              <Button asChild size="sm" variant="outline">
                <Link scroll={false} prefetch={false} href={rowUrl(filter, page + 1)}>Next</Link>
              </Button>
            ) : <Button type="button" size="sm" variant="outline" disabled>Next</Button>}
          </div>
        </div>
        {rows.length === 0 ? (
          <AdmissionsEmptyState title="No records in this category" />
        ) : (
          <AdmissionsDataTable>
            <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
              <tr>
                <th className="px-2 py-2 font-semibold">Row</th>
                <th className="px-2 py-2 font-semibold">Name / Mobile</th>
                <th className="px-2 py-2 font-semibold">College / Department</th>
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
                const collegeName = row.normalized_payload?.collegeName ?? row.sanitized_payload?.college_name ?? "";
                const collegeDegree = row.normalized_payload?.collegeDegree ?? row.sanitized_payload?.college_degree ?? "";
                return (
                  <tr key={row.id} className="border-b border-[var(--issm-line)]">
                    <td className="px-2 py-3 font-mono text-xs">{row.row_number}</td>
                    <td className="px-2 py-3">{rowLabel(row)}</td>
                    <td className="max-w-[240px] break-words px-2 py-3 text-xs">
                      {collegeName || collegeDegree ? (
                        <>
                          {collegeName ? <div>{collegeName}</div> : null}
                          {collegeDegree ? <div className="text-[var(--issm-muted)]">{collegeDegree}</div> : null}
                        </>
                      ) : "-"}
                    </td>
                    <td className="px-2 py-3 text-xs">{counsellorLabel(row, staffNamesById)}</td>
                    <td className="px-2 py-3">
                      <AdmissionsStatusBadge label={status === "DUPLICATE" ? (row.match_reason?.startsWith("AMBIGUOUS_DUPLICATE") ? "Conflicting match" : existingLeadId ? "Existing lead" : "Repeated in file") : displayRowStatus(status)} tone={toneForRowStatus(status)} />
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
          onDeleted={() => router.replace(`${BASE}?view=history`)}
        />
      ) : null}
    </div>
  );
}
