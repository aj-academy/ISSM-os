"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  AcademicIconAction,
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import { FacultyTwiceDailySessionsDeskTable } from "@/components/attendance/attendance-desk-data-tables";
import { displayConductOrLifecycle, TWICE_DAILY_SLOT_DEFAULTS } from "@/lib/attendance/policy";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import { cn } from "@/lib/utils";
import { openTwiceDailyAttendanceAction } from "@/server/actions/attendance";
import type { FacultyTwiceDailySessionSummary } from "@/types/attendance";

type SlotTab = "MORNING" | "AFTERNOON";

function formatAmPm(hhmm: string) {
  const [hRaw, mRaw] = hhmm.split(":");
  const h = Number(hRaw);
  const m = mRaw ?? "00";
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = ((h + 11) % 12) + 1;
  return `${hour12}:${m} ${suffix}`;
}

export function FacultyClassStudentsAttendance({
  today,
  initialDate,
  morning,
  afternoon,
  institutionTimeZone,
  dateError,
}: {
  today: string;
  initialDate: string;
  morning: FacultyTwiceDailySessionSummary[];
  afternoon: FacultyTwiceDailySessionSummary[];
  institutionTimeZone?: string | null;
  dateError?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [slot, setSlot] = useState<SlotTab>("MORNING");
  const [error, setError] = useState<string | null>(dateError ?? null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const rows = slot === "MORNING" ? morning : afternoon;

  const deskRows = useMemo(
    () =>
      rows.map((row) => ({
        key: row.classTeacherAssignmentId ?? row.sectionId,
        label: row.label,
        subjectName: row.subjectName,
        statusLabel: displayConductOrLifecycle({
          lifecycleStatus: row.sessionStatus,
          conductStatus: row.conductStatus,
          collegeLeave: row.collegeLeave,
        }),
        collegeLeave: row.collegeLeave,
        source: row,
      })),
    [rows],
  );

  function onDateChange(value: string) {
    const params = new URLSearchParams();
    params.set("date", value);
    router.push(`/academics/faculty/class-students?${params.toString()}`);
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
    if (!row.classTeacherAssignmentId) {
      setError("Morning/Afternoon attendance requires an active class-teacher assignment.");
      return;
    }
    const key = `${row.classTeacherAssignmentId}:${slot}`;
    setError(null);
    setBusyKey(key);
    startTransition(async () => {
      try {
        const result = await openTwiceDailyAttendanceAction({
          attendanceDate: initialDate,
          dailySlot: slot,
          classTeacherAssignmentId: row.classTeacherAssignmentId!,
        });
        if (!result.ok || !result.sessionId) {
          setError(result.ok ? "Attendance session could not be opened." : result.message);
          return;
        }
        router.push(`/academics/faculty/attendance/session/${result.sessionId}`);
      } finally {
        setBusyKey(null);
      }
    });
  }

  return (
    <AdmissionsSectionCard
      title="Morning and Afternoon attendance"
      description="Class-teacher section presence for the selected institution-local date."
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label
              htmlFor="class-students-attendance-date"
              className="block text-[12px] font-semibold text-[var(--issm-muted)]"
            >
              Attendance date
            </label>
            <input
              id="class-students-attendance-date"
              type="date"
              max={today}
              value={initialDate}
              onChange={(e) => onDateChange(e.target.value)}
              className="h-[34px] rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
            />
          </div>
          <p className="pb-2 text-[12px] text-[var(--issm-muted)]">
            Today: {formatDisplayDate(today, { timeZone: institutionTimeZone })}
          </p>
        </div>

        <div
          className="inline-flex rounded-md border border-[var(--issm-line)] bg-white p-0.5"
          role="tablist"
          aria-label="Class teacher attendance slot"
        >
          {(
            [
              ["MORNING", "Morning", TWICE_DAILY_SLOT_DEFAULTS.MORNING.localTime],
              ["AFTERNOON", "Afternoon", TWICE_DAILY_SLOT_DEFAULTS.AFTERNOON.localTime],
            ] as const
          ).map(([mode, label, localTime]) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={slot === mode}
              title={`${label} · ${formatAmPm(localTime)}`}
              onClick={() => setSlot(mode)}
              className={cn(
                "rounded-[5px] px-3 py-1.5 text-[13px] font-semibold",
                slot === mode
                  ? "bg-[var(--issm-ink)] text-white"
                  : "text-[var(--issm-muted)] hover:bg-accent hover:text-[var(--issm-ink)]",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {error ? <p className="text-[13px] text-destructive">{error}</p> : null}

        {deskRows.length === 0 ? (
          <p className="text-[13px] text-[var(--issm-muted)]">
            No active class-teacher sections for this date. Subject period attendance remains on
            Attendance.
          </p>
        ) : (
          <FacultyTwiceDailySessionsDeskTable
            rows={deskRows}
            renderStatus={(deskRow) =>
              deskRow.collegeLeave
                ? "College Leave / Attendance not required"
                : deskRow.statusLabel
            }
            renderOpenAction={(deskRow) => {
              const row = deskRow.source;
              const key = `${row.classTeacherAssignmentId ?? row.sectionId}:${slot}`;
              return row.sessionId ? (
                <AcademicIconLink
                  label={`Open attendance for ${row.label}`}
                  icon={
                    row.sessionStatus === "SUBMITTED" || row.sessionStatus === "LOCKED"
                      ? "view"
                      : "open"
                  }
                  href={`/academics/faculty/attendance/session/${row.sessionId}`}
                  data-action="OPEN"
                  data-record-id={row.sessionId}
                />
              ) : (
                <AcademicIconActions>
                  <AcademicIconAction
                    label={`Start ${slot === "MORNING" ? "Morning" : "Afternoon"} attendance for ${row.label}`}
                    icon="setup"
                    data-action="START"
                    disabled={pending}
                    loading={pending && busyKey === key}
                    onClick={() => openTwiceDaily(row)}
                  />
                </AcademicIconActions>
              );
            }}
          />
        )}
      </div>
    </AdmissionsSectionCard>
  );
}


