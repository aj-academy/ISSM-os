"use client";



import Link from "next/link";

import { useRouter } from "next/navigation";

import { useState, useTransition } from "react";

import { FacultyClassNotConductedDialog } from "@/components/attendance/faculty-class-not-conducted-dialog";

import { Button } from "@/components/ui/button";

import { displayConductOrLifecycle, TWICE_DAILY_SLOT_DEFAULTS } from "@/lib/attendance/policy";

import {

  openPeriodWiseAttendanceAction,

  openTwiceDailyAttendanceAction,

} from "@/server/actions/attendance";

import type {

  FacultyPeriodClassOption,

  FacultyTwiceDailySessionSummary,

} from "@/types/attendance";

import { cn } from "@/lib/utils";



export type AttendanceModeTab = "MORNING" | "AFTERNOON" | "PERIOD_WISE";



function periodCanMarkNotConducted(row: FacultyPeriodClassOption) {

  if (row.collegeLeave) return false;

  if (row.conductStatus && row.conductStatus !== "CONDUCTED") return false;

  if (row.sessionStatus === "SUBMITTED" || row.sessionStatus === "LOCKED") return false;

  return true;

}



function isNotConductedViewOnly(row: FacultyPeriodClassOption) {

  return Boolean(row.conductStatus && row.conductStatus !== "CONDUCTED");

}



export function FacultyAttendanceLanding({

  today,

  initialDate,

  initialMode,

  twiceDaily,

  periodClasses,

  dateError,

  summary,

}: {

  today: string;

  initialDate: string;

  initialMode: AttendanceModeTab;

  twiceDaily: FacultyTwiceDailySessionSummary[];

  periodClasses: FacultyPeriodClassOption[];

  dateError?: string;

  summary?: {
    assignedClasses: number;
    sessionsConducted: number;
    sessionsSubmitted: number;
    sessionsDraft: number;
    bySubject: Array<{
      subjectName: string;
      sectionLabel: string;
      conducted: number;
      submitted: number;
    }>;
  } | null;

}) {

  const router = useRouter();

  const [pending, startTransition] = useTransition();

  const [error, setError] = useState<string | null>(dateError ?? null);

  const [notConductedTarget, setNotConductedTarget] = useState<FacultyPeriodClassOption | null>(null);

  // Actionable sessions (not yet submitted) first, then by start time.
  const orderedPeriodClasses = [...periodClasses].sort((a, b) => {
    const rank = (row: FacultyPeriodClassOption) => {
      if (row.collegeLeave) return 3;
      if (!row.sessionId || row.sessionStatus === "DRAFT") return 0;
      if (row.sessionStatus === "SUBMITTED" || row.sessionStatus === "LOCKED") return 2;
      return 1;
    };
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return a.startTime.localeCompare(b.startTime);
  });



  function onDateChange(value: string) {

    const params = new URLSearchParams();

    params.set("date", value);

    params.set("mode", initialMode === "PERIOD_WISE" ? "period" : initialMode.toLowerCase());

    router.push(`/academics/faculty/attendance?${params.toString()}`);

  }



  function onMode(mode: AttendanceModeTab) {

    const params = new URLSearchParams();

    params.set("date", initialDate);

    params.set(

      "mode",

      mode === "PERIOD_WISE" ? "period" : mode === "MORNING" ? "morning" : "afternoon",

    );

    router.push(`/academics/faculty/attendance?${params.toString()}`);

  }



  function openTwiceDaily(row: FacultyTwiceDailySessionSummary) {

    if (row.collegeLeave) {

      setError("College Leave — Attendance not required");

      return;

    }

    if (row.sessionId) {

      router.push(`/academics/faculty/attendance/session/${row.sessionId}`);

      return;

    }

    setError(null);

    startTransition(async () => {

      const result = await openTwiceDailyAttendanceAction({

        attendanceDate: initialDate,

        dailySlot: initialMode === "AFTERNOON" ? "AFTERNOON" : "MORNING",

        ...(row.accessSource === "CLASS_TEACHER" && row.classTeacherAssignmentId
          ? { classTeacherAssignmentId: row.classTeacherAssignmentId }
          : { facultyAssignmentId: row.facultyAssignmentId ?? undefined }),

      });

      if (!result.ok || !result.sessionId) {

        setError(result.ok ? "Attendance session could not be opened." : result.message);

        return;

      }

      router.push(`/academics/faculty/attendance/session/${result.sessionId}`);

    });

  }



  function openPeriod(row: FacultyPeriodClassOption) {
    if (row.collegeLeave) {
      setError("College Leave — Attendance not required");
      return;
    }
    if (!row.periodEnded && !row.sessionId) {
      setError(row.finishBlockedReason ?? "Class Finished is available after the period ends.");
      return;
    }
    if (row.sessionId) {
      router.push(`/academics/faculty/attendance/session/${row.sessionId}`);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await openPeriodWiseAttendanceAction({
        attendanceDate: initialDate,
        timetableEntryId: row.timetableEntryId,
        facultyAssignmentId: row.facultyAssignmentId,
      });
      if (!result.ok || !result.sessionId) {
        setError(result.ok ? "Attendance session could not be opened." : result.message);
        return;
      }
      router.push(`/academics/faculty/attendance/session/${result.sessionId}`);
    });
  }



  return (

    <div className="space-y-3">

      <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Attendance</h1>

      {summary ? (
        <div className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
          <p className="text-[12px] font-semibold text-[var(--issm-muted)]">My classes attendance</p>
          <div className="flex flex-wrap gap-4 text-[13px]">
            <span>Assigned classes: {summary.assignedClasses}</span>
            <span>Sessions conducted: {summary.sessionsConducted}</span>
            <span>Sessions submitted: {summary.sessionsSubmitted}</span>
            <span>Draft: {summary.sessionsDraft}</span>
          </div>
          {summary.bySubject.length > 0 ? (
            <div className="academic-table-wrap scrollbar-hidden">
              <table className="academic-table min-w-[480px]">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Section</th>
                    <th>Conducted</th>
                    <th>Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.bySubject.map((row) => (
                    <tr key={`${row.subjectName}:${row.sectionLabel}`}>
                      <td>{row.subjectName}</td>
                      <td>{row.sectionLabel}</td>
                      <td>{row.conducted}</td>
                      <td>{row.submitted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">

        <div className="space-y-1">

          <label htmlFor="attendance-date" className="block text-[12px] font-semibold text-[var(--issm-muted)]">

            Attendance date

          </label>

          <input

            id="attendance-date"

            type="date"

            max={today}

            value={initialDate}

            onChange={(e) => onDateChange(e.target.value)}

            className="h-[34px] rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"

          />

        </div>

        <p className="pb-2 text-[12px] text-[var(--issm-muted)]">Institution-local today: {today}</p>

      </div>



      <div className="inline-flex rounded-md border border-[var(--issm-line)] bg-white p-0.5" role="tablist" aria-label="Attendance mode">

        {(

          [

            ["MORNING", "Morning", `Morning · ${formatAmPm(TWICE_DAILY_SLOT_DEFAULTS.MORNING.localTime)}`],

            ["AFTERNOON", "Afternoon", `Afternoon · ${formatAmPm(TWICE_DAILY_SLOT_DEFAULTS.AFTERNOON.localTime)}`],

            ["PERIOD_WISE", "Period-wise", "Period-wise · timetable classes"],

          ] as const

        ).map(([mode, label, hint]) => (

          <button

            key={mode}

            type="button"

            role="tab"

            aria-selected={initialMode === mode}

            title={hint}

            onClick={() => onMode(mode)}

            className={cn(

              "rounded-[5px] px-3 py-1.5 text-[13px] font-semibold",

              initialMode === mode

                ? "bg-[var(--issm-ink)] text-white"

                : "text-[var(--issm-muted)] hover:bg-accent hover:text-[var(--issm-ink)]",

            )}

          >

            {label}

          </button>

        ))}

      </div>



      <p className="text-[12px] text-[var(--issm-muted)]">

        {initialMode === "MORNING"

          ? `Morning · ${formatAmPm(TWICE_DAILY_SLOT_DEFAULTS.MORNING.localTime)}`

          : initialMode === "AFTERNOON"

            ? `Afternoon · ${formatAmPm(TWICE_DAILY_SLOT_DEFAULTS.AFTERNOON.localTime)}`

            : "Select a scheduled class for this date."}

      </p>



      {error ? <p className="text-[13px] text-destructive">{error}</p> : null}



      {initialMode === "PERIOD_WISE" ? (

        periodClasses.length === 0 ? (

          <div
            data-empty-state="no-classes"
            className="flex flex-col items-start gap-2 rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-8"
          >
            <p className="text-[14px] font-semibold text-[var(--issm-ink)]">
              No classes are scheduled for this date
            </p>
            <p className="text-[13px] text-[var(--issm-muted)]">
              Pick another date above, or switch to Morning / Afternoon if your institution uses twice-daily attendance. Period-wise attendance stays limited to subject assignments.
            </p>
            <Button asChild size="compact" variant="outline">
              <Link href="/academics/faculty/timetable">View my timetable</Link>
            </Button>
          </div>

        ) : (

          <div className="space-y-2">

            {orderedPeriodClasses.map((row) => {

              const displayStatus = displayConductOrLifecycle({

                lifecycleStatus: row.sessionStatus,

                conductStatus: row.conductStatus,

                collegeLeave: row.collegeLeave,

              });

              const viewOnly = isNotConductedViewOnly(row) || row.collegeLeave;

              return (

                <div

                  key={`${row.timetableEntryId}:${row.attendanceDate}`}

                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] bg-white px-3 py-2"

                >

                  <div className="min-w-0 space-y-0.5 text-[13px]">

                    <p className="font-semibold">

                      {row.startTime.slice(0, 5)} – {row.endTime.slice(0, 5)} · {row.subjectName}

                    </p>

                    <p className="text-[12px] text-[var(--issm-muted)]">

                      {row.programmeName} · {row.semesterName} · {row.sectionName}

                      {row.room ? ` · ${row.room}` : ""}

                    </p>

                    <p className="text-[12px] font-semibold">

                      {row.collegeLeave ? "College Leave / Attendance not required" : displayStatus}

                    </p>

                  </div>

                  <div className="flex flex-wrap gap-2">

                    {row.collegeLeave ? null : (

                      <>

                        <Button
                          type="button"
                          size="row"
                          variant="outline"
                          disabled={
                            pending ||
                            (!row.sessionId && !row.periodEnded)
                          }
                          title={
                            !row.sessionId && !row.periodEnded
                              ? (row.finishBlockedReason ??
                                "Class Finished is available after the period ends.")
                              : row.attendanceRecorded
                                ? "View recorded attendance"
                                : "Class Finished — mark attendance"
                          }
                          aria-label={
                            row.sessionId
                              ? `Open attendance for ${row.subjectName}`
                              : `Class Finished for ${row.subjectName}`
                          }
                          onClick={() => openPeriod(row)}
                        >
                          {row.sessionId
                            ? viewOnly || row.attendanceRecorded
                              ? "Open"
                              : row.sessionStatus === "DRAFT"
                                ? "Continue attendance"
                                : "Open"
                            : "Class Finished"}
                        </Button>

                        {periodCanMarkNotConducted(row) ? (

                          <Button

                            type="button"

                            size="row"

                            variant="ghost"

                            disabled={pending}

                            onClick={() => setNotConductedTarget(row)}

                          >

                            Class Not Conducted

                          </Button>

                        ) : null}

                      </>

                    )}

                  </div>

                </div>

              );

            })}

          </div>

        )

      ) : twiceDaily.length === 0 ? (

        <div
          data-empty-state="no-sections"
          className="flex flex-col items-start gap-2 rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-8"
        >
          <p className="text-[14px] font-semibold text-[var(--issm-ink)]">
            No assigned sections for this slot
          </p>
          <p className="text-[13px] text-[var(--issm-muted)]">
            You need a subject faculty mapping or an active Class Teacher assignment for this section. Period-wise attendance is not opened from a Class Teacher assignment alone.
          </p>
          <Button asChild size="compact" variant="outline">
            <Link href="/academics/faculty/timetable">View my timetable</Link>
          </Button>
        </div>

      ) : (

        <div className="academic-table-wrap scrollbar-hidden">

          <table className="academic-table min-w-[640px]">

            <thead>

              <tr>

                <th>Section</th>

                <th>Subject</th>

                <th>Status</th>

                <th className="academic-col-actions w-[120px]">Open</th>

              </tr>

            </thead>

            <tbody>

              {twiceDaily.map((row) => {

                const displayStatus = displayConductOrLifecycle({

                  lifecycleStatus: row.sessionStatus,

                  conductStatus: row.conductStatus,

                  collegeLeave: row.collegeLeave,

                });

                return (

                  <tr key={row.classTeacherAssignmentId ?? row.facultyAssignmentId ?? row.sectionId}>

                    <td>{row.label}</td>

                    <td>{row.subjectName}</td>

                    <td>

                      {row.collegeLeave ? "College Leave / Attendance not required" : displayStatus}

                    </td>

                    <td className="academic-col-actions">

                      {row.collegeLeave ? (

                        "—"

                      ) : row.sessionId ? (

                        <Button asChild size="row" variant="outline">

                          <Link href={`/academics/faculty/attendance/session/${row.sessionId}`}>Open</Link>

                        </Button>

                      ) : (

                        <Button

                          type="button"

                          size="row"

                          variant="outline"

                          disabled={pending}

                          onClick={() => openTwiceDaily(row)}

                        >

                          Start

                        </Button>

                      )}

                    </td>

                  </tr>

                );

              })}

            </tbody>

          </table>

        </div>

      )}



      {notConductedTarget ? (

        <FacultyClassNotConductedDialog

          row={notConductedTarget}

          attendanceDate={initialDate}

          onClose={() => setNotConductedTarget(null)}

        />

      ) : null}

    </div>

  );

}



function formatAmPm(hhmm: string) {

  const [hRaw, mRaw] = hhmm.split(":");

  const h = Number(hRaw);

  const m = mRaw ?? "00";

  const suffix = h >= 12 ? "PM" : "AM";

  const hour12 = ((h + 11) % 12) + 1;

  return `${hour12}:${m} ${suffix}`;

}


