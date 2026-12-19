"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import {
  AcademicIconAction,
} from "@/components/academic/academic-icon-action";
import { Button } from "@/components/ui/button";
import {
  saveAttendanceDraftAction,
  submitAttendanceAction,
} from "@/server/actions/attendance";
import { FacultyAttendanceCorrectionDialog } from "@/components/attendance/faculty-attendance-correction-dialog";
import {
  ATTENDANCE_ABSENT_HELPER,
  ATTENDANCE_OD_HELPER,
  ATTENDANCE_STATUS_LABELS,
  type AttendanceStatus,
} from "@/types/attendance";
import type { AttendanceRosterStudent } from "@/types/attendance";
import { cn } from "@/lib/utils";

type Props = {
  sessionId: string;
  initialRoster: AttendanceRosterStudent[];
  readOnly: boolean;
  allowCorrections?: boolean;
  sessionStatusLabel: string;
  submittedAt: string | null;
  pendingCorrectionEntryIds?: string[];
};

type MarkMap = Record<string, AttendanceStatus | null>;

function buildMarks(roster: AttendanceRosterStudent[]): MarkMap {
  const out: MarkMap = {};
  for (const row of roster) {
    out[row.studentProfileId] = row.status;
  }
  return out;
}

function countMarks(roster: AttendanceRosterStudent[], marks: MarkMap) {
  let present = 0;
  let absent = 0;
  let od = 0;
  let unmarked = 0;
  for (const row of roster) {
    const status = marks[row.studentProfileId] ?? null;
    if (status === "PRESENT") present += 1;
    else if (status === "ABSENT") absent += 1;
    else if (status === "OD") od += 1;
    else unmarked += 1;
  }
  return { total: roster.length, present, absent, od, unmarked };
}

export function FacultyAttendanceMarkingWorkspace({
  sessionId,
  initialRoster,
  readOnly,
  allowCorrections = false,
  sessionStatusLabel,
  submittedAt,
  pendingCorrectionEntryIds = [],
}: Props) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { confirm } = useIssmConfirm();
  const [marks, setMarks] = useState<MarkMap>(() => buildMarks(initialRoster));
  const [chooserFor, setChooserFor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [submittedBanner, setSubmittedBanner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState<AttendanceRosterStudent | null>(null);
  const [pending, startTransition] = useTransition();
  const pendingEntrySet = useMemo(
    () => new Set(pendingCorrectionEntryIds),
    [pendingCorrectionEntryIds],
  );

  const totals = useMemo(() => countMarks(initialRoster, marks), [initialRoster, marks]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return initialRoster;
    return initialRoster.filter(
      (row) =>
        row.fullName.toLowerCase().includes(q) ||
        row.registerNumber.toLowerCase().includes(q),
    );
  }, [initialRoster, query]);

  function setStatus(studentProfileId: string, status: AttendanceStatus) {
    if (readOnly || pending) return;
    setMarks((prev) => ({ ...prev, [studentProfileId]: status }));
    setChooserFor(null);
    setMessage(null);
    setError(null);
  }

  function markAllPresent() {
    if (readOnly || pending) return;
    setMarks((prev) => {
      const next = { ...prev };
      for (const row of initialRoster) {
        next[row.studentProfileId] = "PRESENT";
      }
      return next;
    });
    setChooserFor(null);
    setMessage(null);
    setError(null);
  }

  function clearAll() {
    if (readOnly || pending) return;
    setMarks((prev) => {
      const next = { ...prev };
      for (const row of initialRoster) {
        next[row.studentProfileId] = null;
      }
      return next;
    });
    setChooserFor(null);
    setMessage(null);
    setError(null);
  }

  function collectMarked() {
    return initialRoster
      .map((row) => {
        const status = marks[row.studentProfileId];
        if (!status) return null;
        return {
          studentProfileId: row.studentProfileId,
          studentEnrolmentId: row.enrolmentId,
          status,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row != null);
  }

  async function onSaveDraft() {
    const payload = collectMarked();
    if (payload.length === 0) {
      setError("Mark at least one student before saving a draft.");
      return;
    }
    const accepted = await confirm({ action: "SAVE" });
    if (!accepted) return;
    setError(null);
    startTransition(async () => {
      const result = await saveAttendanceDraftAction({ sessionId, marks: payload });
      if (!result.ok) {
        const msg = academicFeedbackMessage(
          result.message,
          "Unable to save attendance draft. Please try again.",
        );
        setError(msg);
        toast.error(msg);
        return;
      }
      setMessage("Attendance draft saved.");
      toast.success("Attendance draft saved.");
      // Keep local marks; avoid a full-page reload waterfall after a successful draft.
    });
  }

  function onSubmitClick() {
    if (totals.unmarked > 0) {
      setError(
        `${totals.unmarked} student${totals.unmarked === 1 ? "" : "s"} still need an attendance status.`,
      );
      setConfirmOpen(false);
      return;
    }
    setConfirmOpen(true);
  }

  function onConfirmSubmit() {
    const payload = collectMarked();
    setError(null);
    startTransition(async () => {
      if (payload.length > 0) {
        const draft = await saveAttendanceDraftAction({ sessionId, marks: payload });
        if (!draft.ok) {
          const msg = academicFeedbackMessage(
            draft.message,
            "Unable to save attendance. Please try again.",
          );
          setError(msg);
          toast.error(msg);
          setConfirmOpen(false);
          return;
        }
      }
      const result = await submitAttendanceAction({ sessionId });
      setConfirmOpen(false);
      if (!result.ok) {
        const lower = (result.message ?? "").toLowerCase();
        const msg =
          lower.includes("already") || lower.includes("duplicate")
            ? "Attendance has already been recorded for this class."
            : academicFeedbackMessage(result.message, "Unable to submit attendance. Please try again.");
        setError(msg);
        toast.error(msg);
        return;
      }
      setMessage("Attendance submitted successfully.");
      toast.success("Attendance submitted successfully.");
      setSubmittedBanner(true);
      router.refresh();
    });
  }

  const showCorrections = readOnly && allowCorrections;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="rounded-md border border-[var(--issm-line)] bg-white px-2 py-1 font-semibold">
          {sessionStatusLabel}
        </span>
        {submittedAt ? (
          <span className="text-[var(--issm-muted)]">
            Submitted {formatDisplayDateTime(submittedAt)}
          </span>
        ) : null}
        <span className="text-[var(--issm-muted)]">
          {totals.total - totals.unmarked} of {totals.total} marked
        </span>
      </div>

      <div className="flex flex-wrap gap-2 text-[12px] text-[var(--issm-muted)]">
        <span>Total {totals.total}</span>
        <span>Present {totals.present}</span>
        <span>Absent {totals.absent}</span>
        <span>OD {totals.od}</span>
        {!readOnly ? <span>Unmarked {totals.unmarked}</span> : null}
      </div>

      {!readOnly ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="row" variant="outline" disabled={pending} onClick={markAllPresent}>
            Mark All Present
          </Button>
          <Button type="button" size="row" variant="ghost" disabled={pending} onClick={clearAll}>
            Clear All
          </Button>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button type="button" size="row" variant="outline" disabled={pending} onClick={onSaveDraft} loading={pending} loadingLabel="Saving…">
              Save Draft
            </Button>
            <Button type="button" size="row" disabled={pending} onClick={onSubmitClick}>
              Submit Attendance
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="attendance-roster-search">
          Search students
        </label>
        <input
          id="attendance-roster-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name or register no."
          className="h-[34px] w-full max-w-[280px] rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
        />
      </div>

      {error ? (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      {submittedBanner || (readOnly && submittedAt) ? (
        <div
          role="status"
          data-success-state="attendance-submitted"
          className="space-y-2 rounded-md border border-[var(--issm-line)] bg-[#f4faf6] px-3 py-3"
        >
          <p className="text-[14px] font-semibold text-[var(--issm-ink)]">
            {message ?? "Attendance submitted"}
          </p>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Status is Submitted. Corrections can be requested if needed. Continue with your next class.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="compact">
              <Link href="/academics/faculty/attendance">Next class</Link>
            </Button>
            <Button asChild size="compact" variant="outline">
              <Link href="/academics/faculty">Dashboard</Link>
            </Button>
          </div>
        </div>
      ) : message ? (
        <p role="status" className="text-[13px] text-[var(--issm-muted)]">
          {message}
        </p>
      ) : null}

      {initialRoster.length === 0 ? (
        <p className="py-6 text-[13px] text-[var(--issm-muted)]">
          No active students were found for this section.
        </p>
      ) : (
        <div className="academic-table-wrap scrollbar-hidden">
          <table className="academic-table min-w-[720px]">
            <thead>
              <tr>
                <th className="w-[56px]">S.No.</th>
                <th>Student</th>
                <th className="w-[140px]">Register No.</th>
                <th>Status</th>
                {showCorrections ? <th className="academic-col-actions w-[140px]">Correction</th> : null}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, index) => {
                const status = marks[row.studentProfileId] ?? null;
                const hasPending = row.entryId != null && pendingEntrySet.has(row.entryId);
                const chooserOpen = chooserFor === row.studentProfileId;
                const notPresentSelected = status === "ABSENT" || status === "OD";
                return (
                  <tr key={row.studentProfileId}>
                    <td>{index + 1}</td>
                    <td>{row.fullName}</td>
                    <td>{row.registerNumber}</td>
                    <td>
                      {readOnly ? (
                        <span className="text-[12px] font-semibold">
                          {status ? ATTENDANCE_STATUS_LABELS[status] : "—"}
                        </span>
                      ) : (
                        <div className="space-y-1">
                          <div
                            className="flex flex-wrap gap-1"
                            role="group"
                            aria-label={`Status for ${row.fullName}`}
                          >
                            <button
                              type="button"
                              disabled={pending}
                              aria-pressed={status === "PRESENT"}
                              onClick={() => setStatus(row.studentProfileId, "PRESENT")}
                              className={cn(
                                "h-7 rounded-md border px-2 text-[12px] font-semibold transition-colors",
                                status === "PRESENT"
                                  ? "border-[var(--issm-ink)] bg-[var(--issm-ink)] text-white"
                                  : "border-[var(--issm-line)] bg-white text-[var(--issm-ink)] hover:bg-accent",
                              )}
                            >
                              Present
                            </button>
                            <button
                              type="button"
                              disabled={pending}
                              aria-pressed={notPresentSelected}
                              aria-expanded={chooserOpen}
                              onClick={() => {
                                if (pending) return;
                                setChooserFor(chooserOpen ? null : row.studentProfileId);
                              }}
                              className={cn(
                                "h-7 rounded-md border px-2 text-[12px] font-semibold transition-colors",
                                notPresentSelected
                                  ? "border-[var(--issm-ink)] bg-[var(--issm-ink)] text-white"
                                  : "border-[var(--issm-line)] bg-white text-[var(--issm-ink)] hover:bg-accent",
                              )}
                            >
                              {notPresentSelected ? ATTENDANCE_STATUS_LABELS[status!] : "Not Present"}
                            </button>
                          </div>
                          {chooserOpen ? (
                            <div className="flex flex-wrap gap-1 rounded-md border border-[var(--issm-line)] bg-accent/40 p-1.5">
                              <button
                                type="button"
                                disabled={pending}
                                title={ATTENDANCE_ABSENT_HELPER}
                                onClick={() => setStatus(row.studentProfileId, "ABSENT")}
                                className={cn(
                                  "h-7 rounded-md border px-2 text-[12px] font-semibold",
                                  status === "ABSENT"
                                    ? "border-[var(--issm-ink)] bg-[var(--issm-ink)] text-white"
                                    : "border-[var(--issm-line)] bg-white",
                                )}
                              >
                                Absent
                              </button>
                              <button
                                type="button"
                                disabled={pending}
                                title={ATTENDANCE_OD_HELPER}
                                onClick={() => setStatus(row.studentProfileId, "OD")}
                                className={cn(
                                  "h-7 rounded-md border px-2 text-[12px] font-semibold",
                                  status === "OD"
                                    ? "border-[var(--issm-ink)] bg-[var(--issm-ink)] text-white"
                                    : "border-[var(--issm-line)] bg-white",
                                )}
                              >
                                OD
                              </button>
                              <p className="w-full text-[11px] text-[var(--issm-muted)]">
                                Absent: {ATTENDANCE_ABSENT_HELPER}. OD: {ATTENDANCE_OD_HELPER}.
                              </p>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </td>
                    {showCorrections ? (
                      <td className="academic-col-actions">
                        {row.entryId && status ? (
                          <AcademicIconAction
                            label={`Request correction for ${row.fullName}`}
                            icon="edit"
                            data-action="REQUEST_CORRECTION"
                            data-record-id={row.entryId}
                            disabled={hasPending}
                            loading={hasPending}
                            onClick={() => setCorrectionTarget(row)}
                          />
                        ) : (
                          "—"
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {confirmOpen ? (
        <AcademicDialog
          title="Submit attendance?"
          description={`${totals.total} students have been marked. After submission, direct editing will be locked. Any changes will require the attendance correction process.`}
          size="sm"
          onClose={() => {
            if (!pending) setConfirmOpen(false);
          }}
          footer={
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button type="button" size="compact" disabled={pending} onClick={onConfirmSubmit} loading={pending} loadingLabel="Submitting…">
                Submit Attendance
              </Button>
            </div>
          }
        >
          <p className="text-[13px] text-[var(--issm-muted)]">
            Present {totals.present} · Absent {totals.absent} · OD {totals.od}
          </p>
        </AcademicDialog>
      ) : null}

      {correctionTarget && correctionTarget.entryId && correctionTarget.status ? (
        <FacultyAttendanceCorrectionDialog
          sessionId={sessionId}
          entryId={correctionTarget.entryId}
          studentName={correctionTarget.fullName}
          registerNumber={correctionTarget.registerNumber}
          originalStatus={correctionTarget.status}
          pendingRequest={pendingEntrySet.has(correctionTarget.entryId)}
          onClose={() => setCorrectionTarget(null)}
        />
      ) : null}
    </div>
  );
}
