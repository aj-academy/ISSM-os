"use client";

import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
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

  if (!open || typeof document === "undefined") {
    return null;
  }

  function handleSubmit() {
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
      const formData = new FormData();
      formData.set("institutionId", institutionId);
      formData.set("reason", reason);
      if (reasonNotes.trim()) formData.set("reasonNotes", reasonNotes.trim());

      const result =
        mode === "bulk"
          ? await bulkDeleteLeadsAction(
              (() => {
                formData.set("leadIds", (leadIds ?? []).join(","));
                return formData;
              })(),
            )
          : await deleteLeadAction(
              (() => {
                formData.set("id", leadId ?? "");
                return formData;
              })(),
            );

      if (!result.ok) {
        setError(result.message);
        return;
      }
      onSuccess?.(result.message);
      onClose();
      setReason("");
      setReasonNotes("");
    });
  }

  const dialogTitle =
    mode === "bulk" ? `Delete ${leadIds?.length ?? 0} selected leads?` : "Delete this lead?";

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onClick={() => (!pending ? onClose() : undefined)}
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
        <label className="mt-3 block text-xs font-semibold text-[var(--issm-navy)]">
          Reason (required)
          <select
            className="mt-1 w-full rounded border border-[var(--issm-line)] px-2 py-1.5 text-sm"
            value={reason}
            onChange={(event) => setReason(event.target.value as AdmissionLeadArchiveReason | "")}
            disabled={pending}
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
              disabled={pending}
              maxLength={500}
            />
          </label>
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
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded bg-[var(--issm-navy)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
            disabled={pending}
            onClick={handleSubmit}
          >
            {pending ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}