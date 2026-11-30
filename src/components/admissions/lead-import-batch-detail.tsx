"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsPageHeader,
  AdmissionsProgressLoader,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  confirmLeadImportAction,
  continueLeadImportAction,
  discardLeadImportOptionalFieldsAction,
  exportLeadImportDuplicateCsvAction,
  exportLeadImportRejectedCsvAction,
  type AdmissionsLeadImportActionResult,
} from "@/server/actions/admissions-lead-import";
import { isLeadImportSingleNameLast } from "@/lib/admissions/lead-import-validation";
import {
  resumeStaleImportBatchAction,
  type AdmissionsCommunicationsActionResult,
} from "@/server/actions/admissions-communications";
import {
  ADMISSION_LEAD_IMPORT_ASSIGNMENT_STRATEGY_LABELS,
  admissionLeadSourceLabel,
  type AdmissionLeadImportAssignmentStrategy,
  type AdmissionLeadImportBatch,
  type AdmissionLeadImportRow,
} from "@/types/admissions";

const BASE = "/admissions/imports";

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
  batch,
  rows,
  staffNamesById,
  canManageLeadOps,
  roleLabel,
}: {
  batch: AdmissionLeadImportBatch;
  rows: AdmissionLeadImportRow[];
  staffNamesById: Record<string, string>;
  canManageLeadOps: boolean;
  roleLabel: string;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportPending, setExportPending] = useState(false);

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
      router.refresh();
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
        if (!cancelled) router.refresh();
        if (!cancelled && result.ok === false) {
          // Leave toast to the manual Continue path; keep polling for transient lease misses.
        }
      } finally {
        autoAdvanceBusy.current = false;
      }
    };
    const id = window.setInterval(() => {
      void tick();
    }, 4_000);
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
  const assignedCreatedCount = acceptedRows.filter((row) => Boolean(row.assigned_to_user_id)).length;
  const readyCount = batch.status === "PREVIEWED" ? validRows.length : batch.valid_rows;
  const canConfirm = batch.status === "PREVIEWED" && readyCount > 0 && needsReviewRows.length === 0;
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
          <Button asChild variant="outline" size="sm">
            <Link href={BASE}>Back to imports</Link>
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <AdmissionsStatCard
          label="Ready"
          value={String(readyCount)}
          hint={`${batch.total_rows} uploaded`}
          tone="success"
        />
        <AdmissionsStatCard
          label="Existing"
          value={String(batch.duplicate_rows)}
          hint="Matched existing lead"
          tone="warning"
        />
        <AdmissionsStatCard
          label="Needs review"
          value={String(needsReviewRows.length)}
          hint="Optional fields unresolved"
          tone="warning"
        />
        <AdmissionsStatCard
          label="Invalid"
          value={String(invalidRows.filter((row) => row.status === "INVALID").length)}
          hint="Blocking errors only"
          tone="danger"
        />
        <AdmissionsStatCard
          label="Created"
          value={String(batch.accepted_rows)}
          hint={batch.status === "COMPLETED" || batch.status === "PARTIAL" ? "Import result" : "After confirm"}
          tone="brand"
        />
      </div>

      {batch.status === "COMPLETED" || batch.status === "PARTIAL" ? (
        <AdmissionsSectionCard
          title="Import completed"
          description={`${batch.accepted_rows} created · ${assignedCreatedCount} assigned · ${batch.duplicate_rows} skipped duplicates · ${batch.invalid_rows + batch.failed_rows} failed/invalid`}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href="/admissions/leads">View Imported Leads</Link>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleExportInvalid}
                disabled={exportPending || invalidRows.length === 0}
              >
                Download Error Rows
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={BASE}>Import Another File</Link>
              </Button>
            </div>
          }
        >
          <dl className="m-0 grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Created</dt>
              <dd className="m-0 font-semibold">{batch.accepted_rows}</dd>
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
              <dd className="m-0">{batch.duplicate_rows}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Failed</dt>
              <dd className="m-0">{batch.invalid_rows + batch.failed_rows}</dd>
            </div>
          </dl>
          <p className="m-0 mt-3 text-sm text-[var(--issm-muted)]">
            Duplicates were not overwritten. Owners, status, and history on existing leads were left unchanged.
          </p>
        </AdmissionsSectionCard>
      ) : null}

      {batch.status === "PREVIEWED" ? (
        <AdmissionsSectionCard
          title={readyCount > 0 ? "Ready to import" : "Resolve issues to continue"}
          description={
            readyCount > 0
              ? `${readyCount} ready · ${duplicateRows.length} existing · ${needsReviewRows.length} need review · ${invalidRows.filter((r) => r.status === "INVALID").length} invalid`
              : needsReviewRows.length > 0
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
                Existing leads
              </dt>
              <dd className="m-0">{batch.duplicate_rows}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Needs review
              </dt>
              <dd className="m-0">{needsReviewRows.length}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Invalid</dt>
              <dd className="m-0">{invalidRows.filter((r) => r.status === "INVALID").length}</dd>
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
              ? `Import ${readyCount} ready leads. Assignment: ${assignmentLabel}. Existing (${batch.duplicate_rows}) and invalid rows are excluded.`
              : needsReviewRows.length > 0
                ? "Resolve optional warnings first, or import without optional fields."
                : "Resolve Issues to Continue"
            : "Only READY rows are imported. Existing and invalid rows are skipped and can be exported below."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleExportInvalid}
              disabled={exportPending || invalidRows.length === 0}
            >
              {exportPending ? "Exporting…" : `Download Invalid Rows (${invalidRows.length})`}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleExportDuplicates}
              disabled={exportPending || duplicateRows.length === 0}
            >
              {exportPending ? "Exporting…" : `Download Duplicate Rows (${duplicateRows.length})`}
            </Button>
            {canManageLeadOps && batch.status === "PREVIEWED" && needsReviewRows.length > 0 ? (
              <form data-issm-confirm="save" action={discardAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" variant="outline" disabled={discardPending}>
                  {discardPending
                    ? "Updating…"
                    : `Import without optional fields (${needsReviewRows.length})`}
                </Button>
              </form>
            ) : null}
            {canManageLeadOps && batch.status === "PREVIEWED" ? (
              <form data-issm-confirm="save" action={confirmAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" disabled={confirmPending || !canConfirm}>
                  {confirmPending
                    ? "Importing…"
                    : canConfirm
                      ? `Import ${readyCount} Leads`
                      : "Resolve Issues to Continue"}
                </Button>
              </form>
            ) : null}
            {canManageLeadOps && batch.status === "IMPORTING" ? (
              <form data-issm-confirm="save" action={continueAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" disabled={continuePending}>
                  {continuePending ? "Importing…" : "Continue import"}
                </Button>
              </form>
            ) : null}
            {canManageLeadOps &&
            batch.status === "FAILED" &&
            batch.failure_message === "STALE_IMPORTING" ? (
              <form data-issm-confirm="save" action={resumeAction}>
                <input type="hidden" name="batchId" value={batch.id} />
                <Button type="submit" disabled={resumePending}>
                  {resumePending ? "Resuming…" : "Resume stale import"}
                </Button>
              </form>
            ) : null}
          </div>
        }
      >
        {exportError ? (
          <p className="mb-2 text-sm text-red-700" role="alert">
            {exportError}
          </p>
        ) : null}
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
                batch.valid_rows > 0
                  ? Math.min(
                      100,
                      Math.round((batch.processed_rows / Math.max(1, batch.valid_rows)) * 100),
                    )
                  : undefined
              }
              detail={
                batch.valid_rows > 0
                  ? `${batch.processed_rows} of ${batch.valid_rows} valid rows processed${
                      batch.failed_rows > 0 ? ` · ${batch.failed_rows} failed` : ""
                    }. Auto-advances every few seconds; use Continue import to push the next chunk.`
                  : "Preparing realtime progress from the import batch…"
              }
              className="py-4"
            />
          </div>
        ) : null}
        {batch.status === "PARTIAL" ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Import finished with {batch.accepted_rows} leads created and {batch.failed_rows} rows failed. Failed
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
        description={`${validRows.length} ready · ${duplicateRows.length} existing · ${needsReviewRows.length} need review · ${invalidRows.length} invalid`}
      >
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
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-[var(--issm-line)]">
                  <td className="px-2 py-3 font-mono text-xs">{row.row_number}</td>
                  <td className="px-2 py-3">{rowLabel(row)}</td>
                  <td className="px-2 py-3 text-xs">{counsellorLabel(row, staffNamesById)}</td>
                  <td className="px-2 py-3">
                    <AdmissionsStatusBadge
                      label={displayRowStatus(row.status)}
                      tone={toneForRowStatus(row.status)}
                    />
                  </td>
                  <td className="px-2 py-3 text-xs text-[var(--issm-muted)]">
                    {row.status === "INVALID" || row.status === "NEEDS_REVIEW" || row.status === "SKIPPED"
                      ? row.validation_reason ?? "—"
                      : row.status === "DUPLICATE"
                        ? row.match_reason ?? "—"
                        : "—"}
                  </td>
                  <td className="px-2 py-3">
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
                  <td className="px-2 py-3">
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
    </div>
  );
}
