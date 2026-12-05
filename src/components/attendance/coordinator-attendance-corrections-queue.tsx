"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import {
  approveAttendanceCorrectionAction,
  rejectAttendanceCorrectionAction,
} from "@/server/actions/attendance";
import {
  ATTENDANCE_STATUS_LABELS,
  type AttendanceCorrectionListItem,
  type AttendanceStatus,
} from "@/types/attendance";

type Props = {
  rows: AttendanceCorrectionListItem[];
};

export function CoordinatorAttendanceCorrectionsQueue({ rows }: Props) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [active, setActive] = useState<AttendanceCorrectionListItem | null>(null);
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function openReview(row: AttendanceCorrectionListItem, next: "approve" | "reject") {
    setActive(row);
    setMode(next);
    setComment("");
    setError(null);
  }

  function close() {
    if (pending) return;
    setActive(null);
    setMode(null);
    setComment("");
    setError(null);
  }

  function confirm() {
    if (!active || !mode) return;
    setError(null);
    startTransition(async () => {
      const result =
        mode === "approve"
          ? await approveAttendanceCorrectionAction({
              requestId: active.id,
              reviewComment: comment.trim() || null,
            })
          : await rejectAttendanceCorrectionAction({
              requestId: active.id,
              reviewComment: comment.trim() || null,
            });
      if (!result.ok) {
        const message = academicFeedbackMessage(
          result.message,
          mode === "approve"
            ? "Unable to approve this correction. Please try again."
            : "Unable to reject this correction. Please try again.",
        );
        setError(message);
        toast.error(message);
        return;
      }
      toast.success(mode === "approve" ? "Attendance correction approved." : "Attendance correction rejected.");
      close();
      router.refresh();
    });
  }

  if (rows.length === 0) {
    return (
      <div
        data-empty-state="no-corrections"
        className="rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-8 text-center"
      >
        <p className="text-[14px] font-semibold text-[var(--issm-ink)]">
          No pending attendance corrections
        </p>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Faculty correction requests in your scope will appear here for approve or reject.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="academic-table-wrap scrollbar-hidden">
        <table className="academic-table min-w-[880px]">
          <thead>
            <tr>
              <th>Date</th>
              <th>Student</th>
              <th>Change</th>
              <th>Reason</th>
              <th>Context</th>
              <th className="academic-col-actions w-[180px]">Review</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.attendanceDate}</td>
                <td>
                  {row.registerNumber} · {row.studentName}
                </td>
                <td>
                  {ATTENDANCE_STATUS_LABELS[row.originalStatus as AttendanceStatus]} →{" "}
                  {ATTENDANCE_STATUS_LABELS[row.requestedStatus as AttendanceStatus]}
                </td>
                <td className="max-w-[220px] truncate" title={row.reason}>
                  {row.reason}
                </td>
                <td className="max-w-[220px] truncate">
                  {row.programmeName} · {row.sectionName}
                  {row.dailySlot ? ` · ${row.dailySlot === "MORNING" ? "Morning" : "Afternoon"}` : ""}
                </td>
                <td className="academic-col-actions">
                  <AcademicIconActions>
                    <AcademicIconAction
                      label={`Approve correction for ${row.studentName}`}
                      icon="approve"
                      data-action="APPROVE"
                      data-record-id={row.id}
                      onClick={() => openReview(row, "approve")}
                    />
                    <AcademicIconAction
                      label={`Reject correction for ${row.studentName}`}
                      icon="reject"
                      data-action="REJECT"
                      data-record-id={row.id}
                      onClick={() => openReview(row, "reject")}
                    />
                  </AcademicIconActions>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {active && mode ? (
        <AcademicDialog
          title={mode === "approve" ? "Approve correction?" : "Reject correction?"}
          description={`${active.registerNumber} · ${active.studentName}`}
          size="sm"
          onClose={close}
          footer={
            <div className="flex justify-end gap-2">
              <Button type="button" size="compact" variant="outline" disabled={pending} onClick={close}>
                Cancel
              </Button>
              <Button type="button" size="compact" disabled={pending} onClick={confirm}>
                {pending
                  ? mode === "approve"
                    ? "Approving…"
                    : "Rejecting…"
                  : mode === "approve"
                    ? "Approve"
                    : "Reject"}
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-[13px]">
            <p>
              {ATTENDANCE_STATUS_LABELS[active.originalStatus]} →{" "}
              {ATTENDANCE_STATUS_LABELS[active.requestedStatus]}
            </p>
            <p className="text-[var(--issm-muted)]">{active.reason}</p>
            {mode === "approve" ? (
              <p className="text-[var(--issm-muted)]">
                Approving will update the locked attendance entry immediately.
              </p>
            ) : (
              <p className="text-[var(--issm-muted)]">
                Rejecting leaves the attendance entry unchanged.
              </p>
            )}
            <div className="space-y-1">
              <label
                htmlFor="review-comment"
                className="block text-[12px] font-semibold text-[var(--issm-muted)]"
              >
                Review comment (optional)
              </label>
              <textarea
                id="review-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={2}
                maxLength={2000}
                disabled={pending}
                className="w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]"
              />
            </div>
            {error ? <p className="text-destructive">{error}</p> : null}
          </div>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
