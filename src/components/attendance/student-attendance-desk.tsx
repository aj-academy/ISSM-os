"use client";

import { useMemo } from "react";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import {
  ATTENDANCE_CONDUCT_LABELS,
  ATTENDANCE_STATUS_LABELS,
  type AttendanceConductStatus,
  type AttendanceStatus,
} from "@/types/attendance";

type AcademicSummary = {
  displayPercentage: string | null;
  statusLabel: string;
  thresholdPercent: number;
  meetsThreshold: boolean | null;
  presentCount: number;
  odCount: number;
  absentCount: number;
  countedSessions: number;
};

type SubjectRow = {
  subjectId: string;
  subjectName: string;
  conductedPeriods: number;
  presentCount: number;
  odCount: number;
  absentCount: number;
  displayPercentage: string | null;
};

type DailyRow = {
  attendanceDate: string;
  morning: AttendanceStatus | null;
  afternoon: AttendanceStatus | null;
};

type HistoryRow = {
  attendanceDate: string;
  periodLabel: string;
  subjectName: string;
  conductStatus: AttendanceConductStatus;
  studentStatus: AttendanceStatus | null;
};

export function StudentAttendanceDesk({
  summary,
  subjects,
  daily,
  history,
}: {
  summary: AcademicSummary;
  subjects: SubjectRow[];
  daily: DailyRow[];
  history: HistoryRow[];
}) {
  const subjectColumns = useMemo<IssmDataTableColumn<SubjectRow>[]>(
    () => [
      { key: "subject", label: "Subject", getValue: (row) => row.subjectName },
      { key: "conducted", label: "Conducted", getValue: (row) => String(row.conductedPeriods) },
      { key: "present", label: "Present", getValue: (row) => String(row.presentCount) },
      { key: "od", label: "OD", getValue: (row) => String(row.odCount) },
      { key: "absent", label: "Absent", getValue: (row) => String(row.absentCount) },
      { key: "pct", label: "%", getValue: (row) => row.displayPercentage ?? "—" },
    ],
    [],
  );

  const dailyColumns = useMemo<IssmDataTableColumn<DailyRow>[]>(
    () => [
      { key: "date", label: "Date", getValue: (row) => row.attendanceDate },
      { key: "morning", label: "Morning", getValue: (row) => row.morning ?? "—" },
      { key: "afternoon", label: "Afternoon", getValue: (row) => row.afternoon ?? "—" },
    ],
    [],
  );

  const historyColumns = useMemo<IssmDataTableColumn<HistoryRow & { id: string }>[]>(
    () => [
      { key: "date", label: "Date", getValue: (row) => row.attendanceDate },
      { key: "period", label: "Period", getValue: (row) => row.periodLabel },
      { key: "subject", label: "Subject", getValue: (row) => row.subjectName },
      { key: "class", label: "Class", getValue: (row) => ATTENDANCE_CONDUCT_LABELS[row.conductStatus] },
      {
        key: "status",
        label: "Your status",
        getValue: (row) =>
          row.studentStatus ? ATTENDANCE_STATUS_LABELS[row.studentStatus] : "—",
      },
    ],
    [],
  );

  const historyRows = useMemo(
    () =>
      history.map((row, index) => ({
        ...row,
        id: `${row.attendanceDate}:${row.periodLabel}:${index}`,
      })),
    [history],
  );

  return (
    <div className="space-y-4">
      <AdmissionsSectionCard
        title="Academic attendance"
        description={`Threshold: ${summary.thresholdPercent}% · ${
          summary.meetsThreshold == null
            ? "No attendance data"
            : summary.meetsThreshold
              ? "Meets requirement"
              : "Below requirement"
        }`}
      >
        <div className="space-y-3">
          <p className="text-[20px] font-semibold text-[var(--issm-ink)]">
            {summary.displayPercentage ?? "—"}
          </p>
          <p className="text-[13px] text-[var(--issm-muted)]">{summary.statusLabel}</p>
          <AcademicsDeskKpiChips
            ariaLabel="Academic attendance counts"
            items={[
              { key: "present", label: "Present", value: summary.presentCount, active: true },
              { key: "od", label: "OD", value: summary.odCount },
              { key: "absent", label: "Absent", value: summary.absentCount },
              { key: "conducted", label: "Conducted periods", value: summary.countedSessions },
            ]}
          />
          <p className="text-[12px] text-[var(--issm-muted)]">
            Academic attendance is Present plus OD, divided by conducted periods. Morning and afternoon
            presence is shown separately.
          </p>
        </div>
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Subject-wise">
        {subjects.length === 0 ? (
          <p className="text-[13px] text-[var(--issm-muted)]">No conducted period attendance yet.</p>
        ) : (
          <div className="lead-desk-datatable">
            <IssmDataTable
              tableId="student-attendance-subjects"
              className="lead-desk-datatable"
              columnSort={false}
              rows={subjects}
              columns={subjectColumns}
              getRowKey={(row) => row.subjectId}
              searchPlaceholder="Search subject"
              emptyMessage="No conducted period attendance yet."
              tableClassName="min-w-[560px]"
              renderRow={(row) => (
                <>
                  <td>{row.subjectName}</td>
                  <td>{row.conductedPeriods}</td>
                  <td>{row.presentCount}</td>
                  <td>{row.odCount}</td>
                  <td>{row.absentCount}</td>
                  <td>{row.displayPercentage ?? "—"}</td>
                </>
              )}
            />
          </div>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="Daily presence (Morning / Afternoon)">
        {daily.length === 0 ? (
          <p className="text-[13px] text-[var(--issm-muted)]">No daily presence records yet.</p>
        ) : (
          <div className="lead-desk-datatable">
            <IssmDataTable
              tableId="student-attendance-daily"
              className="lead-desk-datatable"
              columnSort={false}
              rows={daily}
              columns={dailyColumns}
              getRowKey={(row) => row.attendanceDate}
              searchPlaceholder="Search date"
              emptyMessage="No daily presence records yet."
              tableClassName="min-w-[420px]"
              renderRow={(row) => (
                <>
                  <td>{formatDisplayDate(row.attendanceDate)}</td>
                  <td>{row.morning ? ATTENDANCE_STATUS_LABELS[row.morning] : "—"}</td>
                  <td>{row.afternoon ? ATTENDANCE_STATUS_LABELS[row.afternoon] : "—"}</td>
                </>
              )}
            />
          </div>
        )}
      </AdmissionsSectionCard>

      <AdmissionsSectionCard title="History">
        {history.length === 0 ? (
          <p className="text-[13px] text-[var(--issm-muted)]">No attendance history yet.</p>
        ) : (
          <div className="lead-desk-datatable">
            <IssmDataTable
              tableId="student-attendance-history"
              className="lead-desk-datatable"
              columnSort={false}
              rows={historyRows}
              columns={historyColumns}
              getRowKey={(row) => row.id}
              searchPlaceholder="Search subject or date"
              emptyMessage="No attendance history yet."
              tableClassName="min-w-[640px]"
              renderRow={(row) => (
                <>
                  <td>{formatDisplayDate(row.attendanceDate)}</td>
                  <td>{row.periodLabel}</td>
                  <td>{row.subjectName}</td>
                  <td>{ATTENDANCE_CONDUCT_LABELS[row.conductStatus]}</td>
                  <td>
                    {row.studentStatus ? ATTENDANCE_STATUS_LABELS[row.studentStatus] : "—"}
                  </td>
                </>
              )}
            />
          </div>
        )}
      </AdmissionsSectionCard>
    </div>
  );
}