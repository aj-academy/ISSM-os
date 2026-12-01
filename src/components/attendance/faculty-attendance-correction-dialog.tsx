"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { requestAttendanceCorrectionAction } from "@/server/actions/attendance";
import {
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUSES,
  type AttendanceStatus,
} from "@/types/attendance";

type Props = {
  sessionId: string;
  entryId: string;
  studentName: string;
  registerNumber: string;
  originalStatus: AttendanceStatus;
  pendingRequest: boolean;
  onClose: () => void;
};

export function FacultyAttendanceCorrectionDialog({
  sessionId,
  entryId,
  studentName,
  registerNumber,
  originalStatus,
  pendingRequest,
  onClose,
}: Props) {
  const router = useRouter();
  const [requestedStatus, setRequestedStatus] = useState<AttendanceStatus | "">(
    "",
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { ask, report } = useGuardedMutation();

  async function onSubmit() {
    if (pendingRequest) {
      setError("A pending correction already exists for this student.");
      return;
    }
    if (!requestedStatus || requestedStatus === originalStatus) {
      setError("Select a different attendance status.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Correction reason is required.");
      return;
    }
    setError(null);
    const accepted = await ask("SAVE", {
      title: "Submit this correction request?",
      message: "Are you sure you want to save these changes?",
      confirmLabel: "Save",
    });
    if (!accepted) return;
    startTransition(async () => {
      const result = await requestAttendanceCorrectionAction({
        entryId,
        requestedStatus,
        reason,
        sessionId,
      });
      if (!result.ok) {
        setError(result.message);
        report({ ok: false, message: result.message });
        return;
      }
      report({ ok: true, message: "Correction request submitted." });
      router.refresh();
      onClose();
    });
  }

  return (
    <AcademicDialog
      title="Request correction"
      description={`${registerNumber} · ${studentName}`}
      size="sm"
      onClose={() => {
        if (!pending) onClose();
      }}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" size="compact" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" size="compact" disabled={pending || pendingRequest} onClick={onSubmit} loading={pending} loadingLabel="Submitting…">
            Submit Request
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-[13px]">
        <p>
          <span className="font-semibold">Current status:</span>{" "}
          {ATTENDANCE_STATUS_LABELS[originalStatus]}
        </p>
        {pendingRequest ? (
          <p className="text-destructive">A pending correction already exists for this entry.</p>
        ) : null}
        <div className="space-y-1">
          <label htmlFor="correction-status" className="block text-[12px] font-semibold text-[var(--issm-muted)]">
            Requested status
          </label>
          <select
            id="correction-status"
            value={requestedStatus}
            onChange={(e) => setRequestedStatus(e.target.value as AttendanceStatus | "")}
            className="h-[34px] w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
            disabled={pending || pendingRequest}
          >
            <option value="">Select status</option>
            {ATTENDANCE_STATUSES.filter((s) => s !== originalStatus).map((status) => (
              <option key={status} value={status}>
                {ATTENDANCE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="correction-reason" className="block text-[12px] font-semibold text-[var(--issm-muted)]">
            Reason <span className="text-destructive">*</span>
          </label>
          <textarea
            id="correction-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={2000}
            disabled={pending || pendingRequest}
            className="w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]"
            placeholder="Explain why this attendance must change"
          />
        </div>
        {error ? <p className="text-destructive">{error}</p> : null}
      </div>
    </AcademicDialog>
  );
}
