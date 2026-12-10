"use client";

import { useMemo, type ReactNode } from "react";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  AcademicIconAction,
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import {
  ATTENDANCE_STATUS_LABELS,
  type AttendanceCorrectionListItem,
  type AttendanceStatus,
  type FacultyTwiceDailySessionSummary,
  type OversightSessionRow,
} from "@/types/attendance";

const ATTENDANCE_REPORT_PAGE_SIZES = [10, 20, 25, 50, 100] as const;

const deskTableChrome =
  "lead-desk-datatable [&_[data-testid=issm-datatable-search]]:pointer-events-none [&_[data-testid=issm-datatable-search]]:absolute [&_[data-testid=issm-datatable-search]]:h-0 [&_[data-testid=issm-datatable-search]]:w-0 [&_[data-testid=issm-datatable-search]]:opacity-0";

type StringMatrixRow = { id: string; cells: string[] };

export function AttendanceReportRowsDeskTable({
  tableId,
  columns,
  rows,
  total,
  page,
  pageSize,
  search = "",
  pending = false,
  emptyMessage,
  noMatchMessage = "No records match this search.",
  onPageChange,
}: {
  tableId: string;
  columns: string[];
  rows: string[][];
  total: number;
  page: number;
  pageSize: number;
  search?: string;
  pending?: boolean;
  emptyMessage: string;
  noMatchMessage?: string;
  onPageChange: (query: { page: number; pageSize: number }) => void;
}) {
  const tableRows = useMemo<StringMatrixRow[]>(
    () =>
      rows.map((cells, index) => ({
        id: `${page}:${index}:${cells[0] ?? "row"}`,
        cells,
      })),
    [rows, page],
  );

  const columnDefs = useMemo<IssmDataTableColumn<StringMatrixRow>[]>(
    () =>
      columns.map((label, index) => ({
        key: `col-${index}`,
        label,
        sortable: false,
        getValue: (row) => row.cells[index] ?? "",
      })),
    [columns],
  );

  return (
    <div className={deskTableChrome}>
      <IssmDataTable
        tableId={tableId}
        className="lead-desk-datatable"
        mode="server"
        columnSort={false}
        pageLocalSort
        preserveDataOnLoading
        rows={tableRows}
        columns={columnDefs}
        getRowKey={(row) => row.id}
        serverTotal={total}
        serverPage={page}
        serverPageSize={pageSize}
        serverSearch={search}
        loading={pending}
        hasActiveSearch={Boolean(search.trim())}
        emptyMessage={emptyMessage}
        noMatchMessage={noMatchMessage}
        pageSizeOptions={ATTENDANCE_REPORT_PAGE_SIZES}
        defaultPageSize={pageSize}
        tableClassName="min-w-[720px]"
        onServerQueryChange={(query) => {
          onPageChange({
            page: query.page,
            pageSize: query.pageSize,
          });
        }}
        renderRow={(row) => (
          <>
            {row.cells.map((cell, cellIndex) => (
              <td key={`${row.id}:${cellIndex}`} className="text-[13px]">
                {cell}
              </td>
            ))}
          </>
        )}
      />
    </div>
  );
}

function subjectSlotLabel(row: OversightSessionRow) {
  return (
    row.subjectName ??
    (row.dailySlot === "AFTERNOON"
      ? "Afternoon"
      : row.dailySlot === "MORNING"
        ? "Morning"
        : "—")
  );
}

export function AttendanceOversightSessionsDeskTable({
  rows,
  variant = "full",
  sessionViewHref,
}: {
  rows: OversightSessionRow[];
  variant?: "full" | "compact";
  sessionViewHref?: (sessionId: string) => string;
}) {
  const columnDefs = useMemo<IssmDataTableColumn<OversightSessionRow>[]>(() => {
    const base: IssmDataTableColumn<OversightSessionRow>[] = [
      {
        key: "programme",
        label: "Programme",
        getValue: (row) => row.programmeName,
      },
      {
        key: "section",
        label: "Section",
        getValue: (row) => row.sectionName,
      },
      {
        key: "subject",
        label: "Subject / Slot",
        getValue: (row) => subjectSlotLabel(row),
      },
    ];
    if (variant === "full") {
      base.push(
        {
          key: "mode",
          label: "Mode",
          getValue: (row) => (row.mode === "TWICE_DAILY" ? "Twice daily" : "Period-wise"),
        },
        {
          key: "present",
          label: "Present",
          getValue: (row) => (row.sessionId ? String(row.presentCount) : "—"),
        },
        {
          key: "absent",
          label: "Absent",
          getValue: (row) => (row.sessionId ? String(row.absentCount) : "—"),
        },
        {
          key: "od",
          label: "OD",
          getValue: (row) => (row.sessionId ? String(row.odCount) : "—"),
        },
      );
    }
    base.push({
      key: "status",
      label: "Status",
      getValue: (row) => row.displayStatus,
    });
    if (variant === "full" && sessionViewHref) {
      base.push({
        key: "actions",
        label: "Open",
        sortable: false,
        getValue: () => "",
        className: "academic-col-actions w-[72px]",
      });
    }
    return base;
  }, [variant, sessionViewHref]);

  return (
    <div className="lead-desk-datatable">
      <IssmDataTable
        tableId={`attendance-oversight-${variant}`}
        className="lead-desk-datatable"
        columnSort={false}
        rows={rows}
        columns={columnDefs}
        getRowKey={(row) =>
          `${row.sessionId ?? "leave"}:${row.programmeName}:${row.sectionName}:${row.displayStatus}`
        }
        searchPlaceholder="Search programme or section"
        emptyMessage="No attendance sessions or College Leave for today."
        noMatchMessage="No sessions match this search."
        tableClassName={variant === "full" ? "min-w-[860px]" : "min-w-[640px]"}
        renderRow={(row) => (
          <>
            <td>{row.programmeName}</td>
            <td>{row.sectionName}</td>
            <td>{subjectSlotLabel(row)}</td>
            {variant === "full" ? (
              <>
                <td>{row.mode === "TWICE_DAILY" ? "Twice daily" : "Period-wise"}</td>
                <td>{row.sessionId ? row.presentCount : "—"}</td>
                <td>{row.sessionId ? row.absentCount : "—"}</td>
                <td>{row.sessionId ? row.odCount : "—"}</td>
              </>
            ) : null}
            <td>{row.displayStatus}</td>
            {variant === "full" && sessionViewHref ? (
              <td className="academic-col-actions">
                {row.sessionId ? (
                  <AcademicIconLink
                    label={`View session ${row.subjectName ?? row.sectionName}`}
                    icon="view"
                    href={sessionViewHref(row.sessionId)}
                    data-action="VIEW"
                    data-record-id={row.sessionId}
                  />
                ) : (
                  "—"
                )}
              </td>
            ) : null}
          </>
        )}
      />
    </div>
  );
}

type CollegeLeaveDeskRow = { id: string; sectionName: string; reason: string };

export function AttendanceCollegeLeaveDeskTable({ rows }: { rows: CollegeLeaveDeskRow[] }) {
  const columns = useMemo<IssmDataTableColumn<CollegeLeaveDeskRow>[]>(
    () => [
      { key: "section", label: "Section", getValue: (row) => row.sectionName },
      { key: "reason", label: "Reason", getValue: (row) => row.reason },
    ],
    [],
  );

  return (
    <div className="lead-desk-datatable">
      <IssmDataTable
        tableId="attendance-college-leave-desk"
        className="lead-desk-datatable"
        columnSort={false}
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search section"
        emptyMessage="No College Leave declared today."
        noMatchMessage="No College Leave rows match this search."
        tableClassName="min-w-[560px]"
        renderRow={(row) => (
          <>
            <td>{row.sectionName}</td>
            <td>{row.reason}</td>
          </>
        )}
      />
    </div>
  );
}

export function CoordinatorAttendanceCorrectionsDeskTable({
  rows,
  onApprove,
  onReject,
}: {
  rows: AttendanceCorrectionListItem[];
  onApprove: (row: AttendanceCorrectionListItem) => void;
  onReject: (row: AttendanceCorrectionListItem) => void;
}) {
  const columns = useMemo<IssmDataTableColumn<AttendanceCorrectionListItem>[]>(
    () => [
      { key: "date", label: "Date", getValue: (row) => row.attendanceDate },
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.registerNumber} ${row.studentName}`,
      },
      {
        key: "change",
        label: "Change",
        getValue: (row) =>
          `${ATTENDANCE_STATUS_LABELS[row.originalStatus as AttendanceStatus]} → ${ATTENDANCE_STATUS_LABELS[row.requestedStatus as AttendanceStatus]}`,
      },
      { key: "reason", label: "Reason", getValue: (row) => row.reason },
      {
        key: "context",
        label: "Context",
        getValue: (row) =>
          `${row.programmeName} · ${row.sectionName}${row.dailySlot ? ` · ${row.dailySlot === "MORNING" ? "Morning" : "Afternoon"}` : ""}`,
      },
      {
        key: "actions",
        label: "Review",
        sortable: false,
        getValue: () => "",
        className: "academic-col-actions w-[180px]",
      },
    ],
    [],
  );

  return (
    <div className="lead-desk-datatable">
      <IssmDataTable
        tableId="coordinator-attendance-corrections"
        className="lead-desk-datatable"
        columnSort={false}
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search student or register number"
        emptyMessage="No pending attendance corrections."
        noMatchMessage="No corrections match this search."
        tableClassName="min-w-[880px]"
        renderRow={(row) => (
          <>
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
                  onClick={() => onApprove(row)}
                />
                <AcademicIconAction
                  label={`Reject correction for ${row.studentName}`}
                  icon="reject"
                  data-action="REJECT"
                  data-record-id={row.id}
                  onClick={() => onReject(row)}
                />
              </AcademicIconActions>
            </td>
          </>
        )}
      />
    </div>
  );
}

export function FacultyAttendanceSummaryBySubjectDeskTable({
  rows,
}: {
  rows: Array<{
    subjectName: string;
    sectionLabel: string;
    conducted: number;
    submitted: number;
  }>;
}) {
  type Row = (typeof rows)[number] & { id: string };
  const mapped = useMemo<Row[]>(
    () => rows.map((row) => ({ ...row, id: `${row.subjectName}:${row.sectionLabel}` })),
    [rows],
  );
  const columns = useMemo<IssmDataTableColumn<Row>[]>(
    () => [
      { key: "subject", label: "Subject", getValue: (row) => row.subjectName },
      { key: "section", label: "Section", getValue: (row) => row.sectionLabel },
      { key: "conducted", label: "Conducted", getValue: (row) => String(row.conducted) },
      { key: "submitted", label: "Submitted", getValue: (row) => String(row.submitted) },
    ],
    [],
  );

  return (
    <div className="lead-desk-datatable">
      <IssmDataTable
        tableId="faculty-attendance-summary-subjects"
        className="lead-desk-datatable"
        columnSort={false}
        rows={mapped}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search subject or section"
        emptyMessage="No subject summary for this window."
        tableClassName="min-w-[480px]"
        renderRow={(row) => (
          <>
            <td>{row.subjectName}</td>
            <td>{row.sectionLabel}</td>
            <td>{row.conducted}</td>
            <td>{row.submitted}</td>
          </>
        )}
      />
    </div>
  );
}

export function AttendanceAdminOpsOverviewPanel({
  today,
  oversightRows,
  collegeLeaveRows,
}: {
  today: string;
  oversightRows: OversightSessionRow[];
  collegeLeaveRows: Array<Record<string, unknown>>;
}) {
  const leaveDeskRows = useMemo<CollegeLeaveDeskRow[]>(
    () =>
      collegeLeaveRows.map((row) => {
        const sections = row.sections as
          | { name?: string }
          | { name?: string }[]
          | null;
        const sectionName = Array.isArray(sections)
          ? sections[0]?.name ?? "—"
          : sections?.name ?? "—";
        return {
          id: String(row.id),
          sectionName,
          reason: String(row.reason ?? "—"),
        };
      }),
    [collegeLeaveRows],
  );

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-[var(--issm-muted)]">Institution-local today: {today}</p>
      <AdmissionsSectionCard title="Sessions" inset>
        {oversightRows.length === 0 ? (
          <p className="py-4 text-[13px] text-[var(--issm-muted)]">
            No attendance sessions or College Leave for today.
          </p>
        ) : (
          <AttendanceOversightSessionsDeskTable
            rows={oversightRows}
            variant="full"
            sessionViewHref={(sessionId) =>
              `/academics/admin/attendance?tab=sessions&sessionId=${sessionId}`
            }
          />
        )}
      </AdmissionsSectionCard>
      <AdmissionsSectionCard title="College Leave" inset>
        {leaveDeskRows.length === 0 ? (
          <p className="text-[13px] text-[var(--issm-muted)]">No College Leave declared today.</p>
        ) : (
          <AttendanceCollegeLeaveDeskTable rows={leaveDeskRows} />
        )}
      </AdmissionsSectionCard>
    </div>
  );
}

export function FacultyTwiceDailySessionsDeskTable({
  rows,
  renderStatus,
  renderOpenAction,
}: {
  rows: Array<{
    key: string;
    label: string;
    subjectName: string;
    statusLabel: string;
    collegeLeave: boolean;
    source: FacultyTwiceDailySessionSummary;
  }>;
  renderStatus: (row: (typeof rows)[number]) => ReactNode;
  renderOpenAction: (row: (typeof rows)[number]) => ReactNode;
}) {
  const columns = useMemo<IssmDataTableColumn<(typeof rows)[number]>[]>(
    () => [
      { key: "section", label: "Section", getValue: (row) => row.label },
      { key: "subject", label: "Subject", getValue: (row) => row.subjectName },
      { key: "status", label: "Status", getValue: (row) => row.statusLabel },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
        className: "academic-col-actions w-[120px]",
      },
    ],
    [],
  );

  return (
    <div className="lead-desk-datatable">
      <IssmDataTable
        tableId="faculty-twice-daily-sessions"
        className="lead-desk-datatable"
        columnSort={false}
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.key}
        searchPlaceholder="Search section or subject"
        emptyMessage="No assigned sections for this slot."
        tableClassName="min-w-[640px]"
        renderRow={(row) => (
          <>
            <td>{row.label}</td>
            <td>{row.subjectName}</td>
            <td>{renderStatus(row)}</td>
            <td className="academic-col-actions">
              {row.collegeLeave ? "—" : renderOpenAction(row)}
            </td>
          </>
        )}
      />
    </div>
  );
}
