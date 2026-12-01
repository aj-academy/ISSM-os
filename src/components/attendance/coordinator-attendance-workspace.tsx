"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { CoordinatorAttendanceCorrectionsQueue } from "@/components/attendance/coordinator-attendance-corrections-queue";
import { Button } from "@/components/ui/button";
import { declareCollegeLeaveAction } from "@/server/actions/attendance";
import type {
  AttendanceCorrectionListItem,
  OversightSessionRow,
} from "@/types/attendance";
import { cn } from "@/lib/utils";

type SectionOption = {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  label: string;
};

type Props = {
  today: string;
  oversightRows: OversightSessionRow[];
  collegeLeaveRows: Array<Record<string, unknown>>;
  sectionOptions: SectionOption[];
  correctionRows: AttendanceCorrectionListItem[];
  initialTab?: "overview" | "corrections";
  hideTabStrip?: boolean;
};

export function CoordinatorAttendanceWorkspace({
  today,
  oversightRows,
  collegeLeaveRows,
  sectionOptions,
  correctionRows,
  initialTab = "overview",
  hideTabStrip = false,
}: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<"overview" | "corrections">(initialTab);
  const [attendanceDate, setAttendanceDate] = useState(today);
  const [sectionKey, setSectionKey] = useState(sectionOptions[0]?.sectionId ?? "");
  const [reason, setReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const selected = sectionOptions.find((s) => s.sectionId === sectionKey) ?? null;

  function openConfirm() {
    if (!selected) {
      setError("Select a section in your scope.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("College Leave reason is required.");
      return;
    }
    setError(null);
    setConfirmOpen(true);
  }

  function declareLeave() {
    if (!selected) return;
    startTransition(async () => {
      const result = await declareCollegeLeaveAction({
        attendanceDate,
        programmeId: selected.programmeId,
        batchId: selected.batchId,
        semesterId: selected.semesterId,
        sectionId: selected.sectionId,
        reason,
      });
      setConfirmOpen(false);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMessage(result.message);
      setReason("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {!hideTabStrip ? (
      <div
        className="inline-flex rounded-md border border-[var(--issm-line)] bg-white p-0.5"
        role="tablist"
        aria-label="Attendance workspace"
      >
        {(
          [
            ["overview", "Overview"],
            ["corrections", "Corrections"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "rounded-[5px] px-3 py-1.5 text-[13px] font-semibold",
              tab === id
                ? "bg-[var(--issm-ink)] text-white"
                : "text-[var(--issm-muted)] hover:bg-accent hover:text-[var(--issm-ink)]",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      ) : null}

      {(hideTabStrip ? initialTab === "corrections" : tab === "corrections") ? (
        <div className="space-y-2">
          <p className="text-[13px] text-[var(--issm-muted)]">
            Review pending post-submit attendance correction requests in your academic scope.
          </p>
          <CoordinatorAttendanceCorrectionsQueue rows={correctionRows} />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <h2 className="text-[13px] font-semibold">Today&apos;s sessions</h2>
            <p className="text-[12px] text-[var(--issm-muted)]">
              Sessions and College Leave for {today} (institution-local).
            </p>
            {oversightRows.length === 0 ? (
              <p className="py-4 text-[13px] text-[var(--issm-muted)]">
                No attendance sessions or College Leave rows for today.
              </p>
            ) : (
              <div className="academic-table-wrap scrollbar-hidden">
                <table className="academic-table min-w-[860px]">
                  <thead>
                    <tr>
                      <th>Programme</th>
                      <th>Section</th>
                      <th>Subject / Slot</th>
                      <th>Present</th>
                      <th>Absent</th>
                      <th>OD</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {oversightRows.map((row, index) => (
                      <tr key={`${row.sessionId ?? "leave"}:${row.sectionName}:${index}`}>
                        <td>{row.programmeName}</td>
                        <td>{row.sectionName}</td>
                        <td>
                          {row.subjectName ??
                            (row.dailySlot === "AFTERNOON"
                              ? "Afternoon"
                              : row.dailySlot === "MORNING"
                                ? "Morning"
                                : "—")}
                        </td>
                        <td>{row.sessionId ? row.presentCount : "—"}</td>
                        <td>{row.sessionId ? row.absentCount : "—"}</td>
                        <td>{row.sessionId ? row.odCount : "—"}</td>
                        <td>{row.displayStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3">
            <h2 className="text-[13px] font-semibold">Leave &amp; Non-Teaching Days</h2>
            <p className="text-[12px] text-[var(--issm-muted)]">
              Declare College Holiday / College Leave for a section. Faculty can mark No Class or
              Faculty Leave from the timetable. Students are not counted absent on these days.
            </p>
            <p className="text-[12px] text-[var(--issm-muted)]">
              Declares leave for a section on a civil date. Attendance is not required for that
              section/date.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="college-leave-date" className="block text-[12px] font-semibold text-[var(--issm-muted)]">
                  Date
                </label>
                <input
                  id="college-leave-date"
                  type="date"
                  max={today}
                  value={attendanceDate}
                  onChange={(e) => setAttendanceDate(e.target.value)}
                  className="h-[34px] w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="college-leave-section" className="block text-[12px] font-semibold text-[var(--issm-muted)]">
                  Section scope
                </label>
                <select
                  id="college-leave-section"
                  value={sectionKey}
                  onChange={(e) => setSectionKey(e.target.value)}
                  className="h-[34px] w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
                >
                  {sectionOptions.length === 0 ? (
                    <option value="">No sections in scope</option>
                  ) : (
                    sectionOptions.map((opt) => (
                      <option key={opt.sectionId} value={opt.sectionId}>
                        {opt.label}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="college-leave-reason" className="block text-[12px] font-semibold text-[var(--issm-muted)]">
                Reason
              </label>
              <textarea
                id="college-leave-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                maxLength={2000}
                className="w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px]"
                placeholder="Holiday / institutional leave reason"
              />
            </div>
            {error ? <p className="text-[13px] text-destructive">{error}</p> : null}
            {message ? <p className="text-[13px] text-[var(--issm-muted)]">{message}</p> : null}
            <Button type="button" size="row" disabled={pending || sectionOptions.length === 0} onClick={openConfirm}>
              Declare College Leave
            </Button>
          </div>

          {collegeLeaveRows.length > 0 ? (
            <div className="space-y-1">
              <h2 className="text-[13px] font-semibold">College Leave today</h2>
              <ul className="space-y-1 text-[13px] text-[var(--issm-muted)]">
                {collegeLeaveRows.map((row) => (
                  <li key={String(row.id)}>
                    {String((row as { reason?: string }).reason ?? "College Leave")}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      {confirmOpen && selected ? (
        <AcademicDialog
          title="Confirm College Leave?"
          description={`${selected.label} · ${attendanceDate}`}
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
              <Button type="button" size="compact" disabled={pending} onClick={declareLeave} loading={pending} loadingLabel="Saving…">
                Confirm
              </Button>
            </div>
          }
        >
          <p className="text-[13px] text-[var(--issm-muted)]">
            Attendance will not be required for this section on this date. Existing draft marks for
            the section may be cleared by the College Leave apply step.
          </p>
        </AcademicDialog>
      ) : null}
    </div>
  );
}
