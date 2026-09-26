"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { Button } from "@/components/ui/button";
import {
  markSessionNotConductedAction,
  openPeriodWiseAttendanceAction,
} from "@/server/actions/attendance";
import type { FacultyNotConductedReason, FacultyPeriodClassOption } from "@/types/attendance";

type Props = {
  row: FacultyPeriodClassOption;
  attendanceDate: string;
  onClose: () => void;
};

export function FacultyClassNotConductedDialog({ row, attendanceDate, onClose }: Props) {
  const router = useRouter();
  const [conductStatus, setConductStatus] = useState<FacultyNotConductedReason | "">("");
  const [reason, setReason] = useState("");
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const isDraftWithPossibleMarks = row.sessionStatus === "DRAFT" && row.sessionId != null;

  function submit(forceWipe: boolean) {
    if (!conductStatus) {
      setError("Select No Class or Faculty Leave.");
      return;
    }
    if (isDraftWithPossibleMarks && !forceWipe && !confirmWipe) {
      setConfirmWipe(true);
      return;
    }
    setError(null);
    startTransition(async () => {
      let sessionId = row.sessionId;
      if (!sessionId) {
        const opened = await openPeriodWiseAttendanceAction({
          attendanceDate,
          timetableEntryId: row.timetableEntryId,
          facultyAssignmentId: row.facultyAssignmentId,
        });
        if (!opened.ok || !opened.sessionId) {
          setError(opened.ok ? "Session could not be opened." : opened.message);
          return;
        }
        sessionId = opened.sessionId;
      }
      const result = await markSessionNotConductedAction({
        sessionId,
        conductStatus,
        reason: reason.trim() || null,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
      onClose();
    });
  }

  return (
    <AcademicDialog
      title="Class Not Conducted"
      description={`${row.subjectName} · ${row.sectionName} · ${attendanceDate}`}
      size="sm"
      onClose={() => {
        if (!pending) onClose();
      }}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" size="compact" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            size="compact"
            disabled={pending}
            onClick={() => submit(confirmWipe)}
          >
            {pending ? "Saving…" : confirmWipe ? "Confirm & Remove Marks" : "Confirm"}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-[13px]">
        {confirmWipe ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/5 px-2 py-2 text-destructive">
            This draft may already have attendance marks. Marking the class not conducted will remove
            those entries. Confirm to continue.
          </p>
        ) : null}
        <div className="space-y-1">
          <p className="text-[12px] font-semibold text-[var(--issm-muted)]">Reason</p>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="radio"
                name="not-conducted-reason"
                checked={conductStatus === "NO_CLASS"}
                onChange={() => setConductStatus("NO_CLASS")}
                disabled={pending}
              />
              No Class
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="radio"
                name="not-conducted-reason"
                checked={conductStatus === "FACULTY_LEAVE"}
                onChange={() => setConductStatus("FACULTY_LEAVE")}
                disabled={pending}
              />
              Faculty Leave
            </label>
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="not-conducted-remarks" className="block text-[12px] font-semibold text-[var(--issm-muted)]">
            Remarks (optional)
          </label>
          <textarea
            id="not-conducted-remarks"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={2000}
            disabled={pending}
            className="w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]"
          />
        </div>
        {error ? <p className="text-destructive">{error}</p> : null}
      </div>
    </AcademicDialog>
  );
}
