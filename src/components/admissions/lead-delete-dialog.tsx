"use client";

import { useMemo, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import {
  ADMISSION_LEAD_DELETE_MAX_SELECTION,
  ADMISSION_LEAD_DELETE_RPC_CHUNK,
} from "@/lib/admissions/lead-deletion-limits";
import {
  ADMISSION_LEAD_ARCHIVE_REASON_LABELS,
  ADMISSION_LEAD_ARCHIVE_REASONS,
  type AdmissionLeadArchiveReason,
} from "@/lib/validation/admissions";
import { bulkDeleteLeadsAction, deleteLeadAction } from "@/server/actions/admissions-leads";

export type LeadDeleteDialogProps = {
  open: boolean;
  onClose: () => void;
  institutionId: string;
  mode: "single" | "bulk";
  leadId?: string;
  leadIds?: string[];
  leadLabel: string;
  onSuccess?: (message: string) => void;
};

type ProgressState = {
  requested: number;
  processed: number;
  deleted: number;
  skipped: number;
  failed: number;
  remaining: number;
  phase: "idle" | "running" | "done";
  skippedDetails: Array<{ leadId: string; reason: string }>;
};

function chunkIds(ids: string[], size: number): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    out.push(ids.slice(i, i + size));
  }
  return out;
}

function downloadFailureReport(
  skippedDetails: Array<{ leadId: string; reason: string }>,
  bulkOperationId?: string,
) {
  if (skippedDetails.length === 0) return;
  const header = "lead_id,reason\n";
  const body = skippedDetails
    .map((row) => `${JSON.stringify(row.leadId)},${JSON.stringify(row.reason)}`)
    .join("\n");
  const blob = new Blob([header + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `lead-deletion-failures-${(bulkOperationId ?? "report").slice(0, 8)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function LeadDeleteDialog({
  open,
  onClose,
  institutionId,
  mode,
  leadId,
  leadIds,
  leadLabel,
  onSuccess,
}: LeadDeleteDialogProps) {
  const [reason, setReason] = useState<AdmissionLeadArchiveReason | "">("");
  const [reasonNotes, setReasonNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [bulkOperationId, setBulkOperationId] = useState<string | null>(null);

  const selectedCount = mode === "bulk" ? (leadIds?.length ?? 0) : 1;
  const overLimit = mode === "bulk" && selectedCount > ADMISSION_LEAD_DELETE_MAX_SELECTION;

  const summaryLine = useMemo(() => {
    if (!progress || progress.phase === "idle") return null;
    return `Deleted ${progress.deleted} · Skipped ${progress.skipped} · Failed ${progress.failed} · Remaining ${progress.remaining}`;
  }, [progress]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  function resetLocal() {
    setReason("");
    setReasonNotes("");
    setError(null);
    setProgress(null);
    setBulkOperationId(null);
  }

  function handleClose() {
    if (pending) return;
    onClose();
    resetLocal();
  }

  function handleSubmit() {
    if (pending) return;
    if (overLimit) {
      setError(`You can delete at most ${ADMISSION_LEAD_DELETE_MAX_SELECTION} leads in one operation.`);
      return;
    }
    if (!reason) {
      setError("Select a deletion reason.");
      return;
    }
    if (reason === "OTHER" && !reasonNotes.trim()) {
      setError("Add a short note when choosing Other.");
      return;
    }
    setError(null);

    startTransition(async () => {
      if (mode !== "bulk") {
        const formData = new FormData();
        formData.set("institutionId", institutionId);
        formData.set("reason", reason);
        if (reasonNotes.trim()) formData.set("reasonNotes", reasonNotes.trim());
        formData.set("id", leadId ?? "");
        setProgress({
          requested: 1,
          processed: 0,
          deleted: 0,
          skipped: 0,
          failed: 0,
          remaining: 1,
          phase: "running",
          skippedDetails: [],
        });
        const result = await deleteLeadAction(formData);
        if (!result.ok) {
          setError(result.message);
          setProgress((prev) =>
            prev
              ? {
                  ...prev,
                  phase: "done",
                  processed: 1,
                  failed: 1,
                  remaining: 0,
                }
              : prev,
          );
          return;
        }
        setProgress({
          requested: 1,
          processed: 1,
          deleted: result.deleted ?? 1,
          skipped: result.skipped ?? 0,
          failed: 0,
          remaining: 0,
          phase: "done",
          skippedDetails: [],
        });
        onSuccess?.(result.message);
        onClose();
        resetLocal();
        return;
      }

      const ids = [...new Set((leadIds ?? []).filter(Boolean))];
      const operationId = crypto.randomUUID();
      setBulkOperationId(operationId);
      const chunks = chunkIds(ids, ADMISSION_LEAD_DELETE_RPC_CHUNK);
      let deleted = 0;
      let skipped = 0;
      let failed = 0;
      const skippedDetails: Array<{ leadId: string; reason: string }> = [];
      let processed = 0;

      setProgress({
        requested: ids.length,
        processed: 0,
        deleted: 0,
        skipped: 0,
        failed: 0,
        remaining: ids.length,
        phase: "running",
        skippedDetails: [],
      });

      for (let index = 0; index < chunks.length; index += 1) {
        const chunk = chunks[index]!;
        const isLast = index === chunks.length - 1;
        const formData = new FormData();
        formData.set("institutionId", institutionId);
        formData.set("reason", reason);
        if (reasonNotes.trim()) formData.set("reasonNotes", reasonNotes.trim());
        formData.set("leadIds", chunk.join(","));
        formData.set("bulkOperationId", operationId);
        formData.set("finalizeNotify", isLast ? "true" : "false");

        const result = await bulkDeleteLeadsAction(formData);
        processed += chunk.length;
        if (result.ok) {
          deleted += result.deleted ?? 0;
          skipped += result.skipped ?? 0;
          for (const row of result.skippedDetails ?? []) {
            skippedDetails.push(row);
          }
        } else if ((result.deleted ?? 0) > 0 || (result.skippedDetails?.length ?? 0) > 0) {
          deleted += result.deleted ?? 0;
          skipped += result.skipped ?? 0;
          for (const row of result.skippedDetails ?? []) {
            skippedDetails.push(row);
          }
        } else {
          failed += chunk.length;
          for (const leadIdValue of chunk) {
            skippedDetails.push({ leadId: leadIdValue, reason: result.message });
          }
          if (index === 0 && deleted === 0 && skipped === 0) {
            setError(result.message);
            setProgress({
              requested: ids.length,
              processed,
              deleted,
              skipped,
              failed,
              remaining: Math.max(0, ids.length - processed),
              phase: "done",
              skippedDetails,
            });
            return;
          }
        }

        setProgress({
          requested: ids.length,
          processed,
          deleted,
          skipped,
          failed,
          remaining: Math.max(0, ids.length - processed),
          phase: index === chunks.length - 1 ? "done" : "running",
          skippedDetails,
        });
      }

      const message =
        failed > 0 || skipped > 0
          ? `Deleted ${deleted} of ${ids.length} lead(s). ${skipped} skipped. ${failed} failed.`
          : `Deleted ${deleted} lead(s).`;
      onSuccess?.(message);
      // Keep dialog open briefly with summary when there are failures; otherwise close.
      if (failed === 0 && skipped === 0) {
        onClose();
        resetLocal();
      }
    });
  }

  const dialogTitle =
    mode === "bulk" ? `Delete ${selectedCount.toLocaleString()} selected leads?` : "Delete this lead?";
  const reasonLabel = reason ? ADMISSION_LEAD_ARCHIVE_REASON_LABELS[reason] : "—";
  const showSummary = Boolean(progress && (progress.phase === "running" || progress.phase === "done"));

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onClick={() => (!pending ? handleClose() : undefined)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded border border-[var(--issm-line)] bg-white p-4 shadow-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="m-0 text-base font-semibold text-[var(--issm-navy)]">{dialogTitle}</h2>
        <p className="mt-2 text-sm text-[var(--issm-muted)]">
          <strong className="text-[var(--issm-navy)]">{leadLabel}</strong> will be removed from
          active Admissions views. This is a recoverable deletion — a Super Admin can restore it
          later from Trash &amp; Recovery.
        </p>

        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-[var(--issm-muted)]">
          <dt>Total selected</dt>
          <dd className="text-right font-semibold text-[var(--issm-navy)]">
            {selectedCount.toLocaleString()}
          </dd>
          <dt>Deletion reason</dt>
          <dd className="text-right font-semibold text-[var(--issm-navy)]">{reasonLabel}</dd>
        </dl>

        <label className="mt-3 block text-xs font-semibold text-[var(--issm-navy)]">
          Reason (required)
          <select
            className="mt-1 w-full rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
            value={reason}
            onChange={(event) => setReason(event.target.value as AdmissionLeadArchiveReason | "")}
            disabled={pending || progress?.phase === "done"}
          >
            <option value="">Select a reason</option>
            {ADMISSION_LEAD_ARCHIVE_REASONS.map((value) => (
              <option key={value} value={value}>
                {ADMISSION_LEAD_ARCHIVE_REASON_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        {reason === "OTHER" || reasonNotes ? (
          <label className="mt-3 block text-xs font-semibold text-[var(--issm-navy)]">
            Notes{reason === "OTHER" ? " (required)" : ""}
            <textarea
              className="mt-1 w-full rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
              rows={2}
              value={reasonNotes}
              onChange={(event) => setReasonNotes(event.target.value)}
              disabled={pending || progress?.phase === "done"}
              maxLength={500}
            />
          </label>
        ) : null}

        {showSummary && progress ? (
          <div className="mt-3 rounded border border-[var(--issm-line)] bg-[var(--issm-canvas,#f8fafc)] p-2 text-xs text-[var(--issm-navy)]">
            <p className="m-0 font-semibold">
              {progress.phase === "running" ? "Processing…" : "Final summary"}
            </p>
            <p className="mt-1 m-0 text-[var(--issm-muted)]">{summaryLine}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded bg-[var(--issm-line)]">
              <div
                className="h-full bg-[var(--issm-navy)] transition-[width] duration-300"
                style={{
                  width: `${progress.requested ? Math.min(100, (progress.processed / progress.requested) * 100) : 0}%`,
                }}
              />
            </div>
            {progress.phase === "done" && progress.skippedDetails.length > 0 ? (
              <button
                type="button"
                className="mt-2 text-[11px] font-semibold text-[var(--issm-brand,#0b3b6b)] underline"
                onClick={() => downloadFailureReport(progress.skippedDetails, bulkOperationId ?? undefined)}
              >
                Download failure report
              </button>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p className="mt-2 text-xs text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="rounded border border-[var(--issm-line)] px-3 py-1.5 text-xs font-semibold"
            disabled={pending}
            onClick={handleClose}
          >
            {progress?.phase === "done" ? "Close" : "Cancel"}
          </button>
          {progress?.phase !== "done" ? (
            <button
              type="button"
              className="rounded bg-[var(--issm-navy)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
              disabled={pending || overLimit}
              onClick={handleSubmit}
            >
              {pending ? "Deleting…" : "Delete"}
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
