"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { FacultyClassNotConductedDialog } from "@/components/attendance/faculty-class-not-conducted-dialog";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { openPeriodWiseAttendanceAction } from "@/server/actions/attendance";
import type { FacultyPeriodClassOption } from "@/types/attendance";

export type FacultyAttendanceStatusFilter =
  | "ALL"
  | "UPCOMING"
  | "ELIGIBLE"
  | "DRAFT"
  | "SUBMITTED"
  | "NOT_CONDUCTED"
  | "LEAVE";

type OccurrenceRow = FacultyPeriodClassOption & {
  id: string;
  sno: number;
  sectionLabel: string;
  conductedLabel: string;
  submittedLabel: string;
  statusKey: FacultyAttendanceStatusFilter;
};

function periodCanMarkNotConducted(row: FacultyPeriodClassOption) {
  if (row.collegeLeave) return false;
  if (row.conductStatus && row.conductStatus !== "CONDUCTED") return false;
  if (row.sessionStatus === "SUBMITTED" || row.sessionStatus === "LOCKED") return false;
  return true;
}

function isNotConductedViewOnly(row: FacultyPeriodClassOption) {
  return Boolean(row.conductStatus && row.conductStatus !== "CONDUCTED");
}

function resolveStatusKey(row: FacultyPeriodClassOption): FacultyAttendanceStatusFilter {
  if (row.collegeLeave) return "LEAVE";
  if (row.conductStatus && row.conductStatus !== "CONDUCTED") return "NOT_CONDUCTED";
  if (row.sessionStatus === "SUBMITTED" || row.sessionStatus === "LOCKED") return "SUBMITTED";
  if (row.sessionStatus === "DRAFT") return "DRAFT";
  if (row.periodEnded) return "ELIGIBLE";
  return "UPCOMING";
}

function sectionContextLabel(row: FacultyPeriodClassOption) {
  return [row.programmeName, row.batchName, row.semesterName, row.sectionName]
    .filter(Boolean)
    .join(" · ");
}

export function FacultyAttendanceLanding({
  today,
  fromDate,
  toDate,
  occurrences,
  dateError,
  summary,
  institutionTimeZone,
}: {
  today: string;
  fromDate: string;
  toDate: string;
  occurrences: FacultyPeriodClassOption[];
  dateError?: string;
  summary?: {
    assignedClasses: number;
    teachingAssignmentCount?: number;
    sessionsConducted: number;
    sessionsSubmitted: number;
    sessionsDraft: number;
  } | null;
  institutionTimeZone?: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(dateError ?? null);
  const [statusFilter, setStatusFilter] = useState<FacultyAttendanceStatusFilter>("ALL");
  const [notConductedTarget, setNotConductedTarget] = useState<FacultyPeriodClassOption | null>(
    null,
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const mappedRows = useMemo<OccurrenceRow[]>(() => {
    const ranked = [...occurrences].sort((a, b) => {
      const rank = (row: FacultyPeriodClassOption) => {
        const key = resolveStatusKey(row);
        if (key === "ELIGIBLE" || key === "DRAFT") return 0;
        if (key === "UPCOMING") return 1;
        if (key === "SUBMITTED") return 2;
        return 3;
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return (
        a.attendanceDate.localeCompare(b.attendanceDate) ||
        a.startTime.localeCompare(b.startTime) ||
        a.subjectName.localeCompare(b.subjectName)
      );
    });
    return ranked.map((row, index) => {
      const statusKey = resolveStatusKey(row);
      const conducted =
        row.conductStatus === "CONDUCTED" ||
        row.sessionStatus === "SUBMITTED" ||
        row.sessionStatus === "LOCKED";
      const submitted =
        row.sessionStatus === "SUBMITTED" || row.sessionStatus === "LOCKED";
      return {
        ...row,
        id: `${row.timetableEntryId}:${row.attendanceDate}`,
        sno: index + 1,
        sectionLabel: sectionContextLabel(row),
        conductedLabel: conducted ? "Yes" : "No",
        submittedLabel: submitted ? "Yes" : "No",
        statusKey,
      };
    });
  }, [occurrences]);

  const filteredRows = useMemo(() => {
    const rows =
      statusFilter === "ALL"
        ? mappedRows
        : mappedRows.filter((row) => row.statusKey === statusFilter);
    return rows.map((row, index) => ({ ...row, sno: index + 1 }));
  }, [mappedRows, statusFilter]);

  const liveKpis = useMemo(() => {
    let upcoming = 0;
    let eligible = 0;
    let draft = 0;
    let submitted = 0;
    for (const row of mappedRows) {
      if (row.statusKey === "UPCOMING") upcoming += 1;
      if (row.statusKey === "ELIGIBLE") eligible += 1;
      if (row.statusKey === "DRAFT") draft += 1;
      if (row.statusKey === "SUBMITTED") submitted += 1;
    }
    return { upcoming, eligible, draft, submitted };
  }, [mappedRows]);

  const columns = useMemo<IssmDataTableColumn<OccurrenceRow>[]>(
    () => [
      { key: "sno", label: "S.No", getValue: (row) => String(row.sno), sortable: false },
      {
        key: "date",
        label: "Date",
        getValue: (row) => formatDisplayDate(row.attendanceDate, { timeZone: institutionTimeZone }),
      },
      { key: "subject", label: "Subject", getValue: (row) => row.subjectName },
      { key: "section", label: "Section", getValue: (row) => row.sectionLabel },
      { key: "conducted", label: "Conducted", getValue: (row) => row.conductedLabel },
      { key: "submitted", label: "Submitted", getValue: (row) => row.submittedLabel },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
        className: "academic-col-actions w-[140px]",
      },
    ],
    [institutionTimeZone],
  );

  function pushRange(nextFrom: string, nextTo: string) {
    const params = new URLSearchParams();
    params.set("from", nextFrom);
    params.set("to", nextTo);
    router.push(`/academics/faculty/attendance?${params.toString()}`);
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
    const key = `${row.timetableEntryId}:${row.attendanceDate}`;
    setError(null);
    setBusyKey(key);
    startTransition(async () => {
      try {
        const result = await openPeriodWiseAttendanceAction({
          attendanceDate: row.attendanceDate,
          timetableEntryId: row.timetableEntryId,
          facultyAssignmentId: row.facultyAssignmentId,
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
    <div className="space-y-3">
      <AdmissionsSectionCard
        title="Attendance"
        description="Scheduled teaching periods — one row per class occurrence."
      >
        <div className="space-y-3">
          <AcademicsDeskKpiChips
            ariaLabel="Faculty attendance summary"
            items={[
              {
                key: "teaching",
                label: "Teaching assignments",
                value: summary?.teachingAssignmentCount ?? summary?.assignedClasses ?? null,
                active: true,
              },
              {
                key: "conducted",
                label: "Conducted",
                value: summary?.sessionsConducted ?? null,
              },
              {
                key: "submitted",
                label: "Submitted",
                value: summary?.sessionsSubmitted ?? liveKpis.submitted,
              },
              { key: "draft", label: "Draft", value: summary?.sessionsDraft ?? liveKpis.draft },
              { key: "eligible", label: "Eligible now", value: liveKpis.eligible },
              { key: "upcoming", label: "Upcoming", value: liveKpis.upcoming },
            ]}
          />

          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label
                htmlFor="attendance-from"
                className="block text-[12px] font-semibold text-[var(--issm-muted)]"
              >
                From
              </label>
              <input
                id="attendance-from"
                type="date"
                max={toDate}
                value={fromDate}
                onChange={(e) => pushRange(e.target.value, toDate)}
                className="h-[34px] rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="attendance-to"
                className="block text-[12px] font-semibold text-[var(--issm-muted)]"
              >
                To
              </label>
              <input
                id="attendance-to"
                type="date"
                min={fromDate}
                value={toDate}
                onChange={(e) => pushRange(fromDate, e.target.value)}
                className="h-[34px] rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="attendance-status"
                className="block text-[12px] font-semibold text-[var(--issm-muted)]"
              >
                Status
              </label>
              <select
                id="attendance-status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as FacultyAttendanceStatusFilter)
                }
                className="h-[34px] rounded-md border border-[var(--issm-line)] bg-white px-3 text-[13px]"
              >
                <option value="ALL">All</option>
                <option value="UPCOMING">Upcoming</option>
                <option value="ELIGIBLE">Eligible</option>
                <option value="DRAFT">Draft</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="NOT_CONDUCTED">Not conducted</option>
                <option value="LEAVE">College leave</option>
              </select>
            </div>
            <p className="pb-2 text-[12px] text-[var(--issm-muted)]">
              Institution-local today: {formatDisplayDate(today, { timeZone: institutionTimeZone })}
            </p>
          </div>

          {error ? <p className="text-[13px] text-destructive">{error}</p> : null}

          {filteredRows.length === 0 ? (
            <div
              data-empty-state="no-classes"
              className="flex flex-col items-start gap-2 rounded-md border border-dashed border-[var(--issm-line)] bg-white px-4 py-8"
            >
              <p className="text-[14px] font-semibold text-[var(--issm-ink)]">
                No scheduled classes in this range
              </p>
              <p className="text-[13px] text-[var(--issm-muted)]">
                Adjust the date range, or open Timetable to finish a class before taking attendance.
                Morning and Afternoon attendance for class-teacher sections is on My Class Students.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="compact" variant="outline">
                  <Link href="/academics/faculty/timetable">View my timetable</Link>
                </Button>
                <Button asChild size="compact" variant="outline">
                  <Link href="/academics/faculty/class-students">My Class Students</Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="lead-desk-datatable">
              <IssmDataTable
                tableId="faculty-attendance-occurrences"
                className="lead-desk-datatable"
                columnSort={false}
                rows={filteredRows}
                columns={columns}
                getRowKey={(row) => row.id}
                searchPlaceholder="Search subject or section"
                emptyMessage="No scheduled classes match this filter."
                tableClassName="min-w-[720px]"
                renderRow={(row) => {
                  const viewOnly = isNotConductedViewOnly(row) || row.collegeLeave;
                  const rowBusy = pending && busyKey === row.id;
                  const upcomingLocked = !row.sessionId && !row.periodEnded;
                  return (
                    <>
                      <td>{row.sno}</td>
                      <td>
                        {formatDisplayDate(row.attendanceDate, {
                          timeZone: institutionTimeZone,
                        })}
                        <div className="text-[11px] text-[var(--issm-muted)]">
                          {row.startTime.slice(0, 5)}–{row.endTime.slice(0, 5)}
                        </div>
                      </td>
                      <td>{row.subjectName}</td>
                      <td>
                        <div>{row.sectionName}</div>
                        <div className="text-[11px] text-[var(--issm-muted)]">
                          {[row.programmeName, row.batchName, row.semesterName]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </td>
                      <td>{row.conductedLabel}</td>
                      <td>{row.submittedLabel}</td>
                      <td className="academic-col-actions">
                        <AcademicIconActions>
                          {row.collegeLeave ? null : (
                            <>
                              <AcademicIconAction
                                label={
                                  upcomingLocked
                                    ? (row.finishBlockedReason ??
                                      "Unavailable until the class is eligible")
                                    : row.sessionId
                                      ? viewOnly || row.attendanceRecorded
                                        ? `View locked attendance for ${row.subjectName}`
                                        : row.sessionStatus === "DRAFT"
                                          ? `Continue attendance for ${row.subjectName}`
                                          : `Open attendance for ${row.subjectName}`
                                      : `Class Finished for ${row.subjectName}`
                                }
                                icon={
                                  row.attendanceRecorded
                                    ? "view"
                                    : row.sessionId
                                      ? "open"
                                      : "setup"
                                }
                                data-action={
                                  row.sessionId
                                    ? row.attendanceRecorded
                                      ? "VIEW"
                                      : "OPEN"
                                    : "CLASS_FINISHED"
                                }
                                disabled={pending || upcomingLocked}
                                loading={rowBusy}
                                onClick={() => openPeriod(row)}
                              />
                              {periodCanMarkNotConducted(row) && row.periodEnded ? (
                                <AcademicIconAction
                                  label={`Mark class not conducted for ${row.subjectName}`}
                                  icon="warning"
                                  data-action="NOT_CONDUCTED"
                                  disabled={pending}
                                  onClick={() => setNotConductedTarget(row)}
                                />
                              ) : null}
                              {row.attendanceRecorded ? (
                                <AcademicIconAction
                                  label={`Request correction for ${row.subjectName}`}
                                  icon="history"
                                  data-action="CORRECTION"
                                  disabled={pending}
                                  onClick={() => {
                                    if (row.sessionId) {
                                      router.push(
                                        `/academics/faculty/attendance/session/${row.sessionId}`,
                                      );
                                    }
                                  }}
                                />
                              ) : null}
                            </>
                          )}
                        </AcademicIconActions>
                      </td>
                    </>
                  );
                }}
              />
            </div>
          )}
        </div>
      </AdmissionsSectionCard>

      {notConductedTarget ? (
        <FacultyClassNotConductedDialog
          row={notConductedTarget}
          attendanceDate={notConductedTarget.attendanceDate}
          onClose={() => setNotConductedTarget(null)}
        />
      ) : null}
    </div>
  );
}
