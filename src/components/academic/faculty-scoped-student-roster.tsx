"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { loadStudentProfileModalAction } from "@/server/actions/academic-action-modals";
import { STUDENT_STATUS_LABELS } from "@/types/people";

export type FacultyScopedStudentRow = {
  id: string;
  registerNumber: string;
  fullName: string;
  groupLabel: string;
};

function StudentQuickViewModal({
  studentId,
  onClose,
}: {
  studentId: string;
  onClose: () => void;
}) {
  const [requestId, setRequestId] = useState(studentId);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("Student Profile");
  const [subtitle, setSubtitle] = useState<string | undefined>();
  const [fields, setFields] = useState<Array<{ label: string; value: string }> | null>(null);

  if (studentId !== requestId) {
    setRequestId(studentId);
    setError(null);
    setName("Student Profile");
    setSubtitle(undefined);
    setFields(null);
  }

  const loading = fields === null && error === null;

  useEffect(() => {
    let cancelled = false;
    void loadStudentProfileModalAction(studentId).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setError(result.message);
        setFields(null);
        return;
      }
      const student = result.data.student;
      setError(null);
      setName(student.full_name);
      setSubtitle(
        `${student.register_number} · ${result.data.statusLabel ?? STUDENT_STATUS_LABELS[student.status] ?? student.status}`,
      );
      setFields([
        { label: "Register number", value: student.register_number },
        { label: "Official email", value: student.official_email || "—" },
        { label: "Mobile", value: student.mobile || "—" },
        { label: "Status", value: result.data.statusLabel },
      ]);
    });
    return () => {
      cancelled = true;
    };
  }, [studentId, reloadKey]);

  return (
    <AcademicsLargeModal
      title={name}
      subtitle={subtitle}
      onClose={onClose}
      loading={loading}
      error={error}
      onRetry={() => {
        setError(null);
        setFields(null);
        setReloadKey((key) => key + 1);
      }}
    >
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        {(fields ?? []).map((field) => (
          <p key={field.label}>
            <span className="text-[var(--issm-muted)]">{field.label}</span>
            <br />
            {field.value}
          </p>
        ))}
      </div>
    </AcademicsLargeModal>
  );
}

export function FacultyScopedStudentRosterTable({
  tableId,
  rows,
  emptyMessage,
  groupHeader,
}: {
  tableId: string;
  rows: FacultyScopedStudentRow[];
  emptyMessage: string;
  groupHeader: string;
}) {
  const [viewId, setViewId] = useState<string | null>(null);
  const columns = useMemo<IssmDataTableColumn<FacultyScopedStudentRow>[]>(
    () => [
      { key: "register", label: "Register no.", getValue: (row) => row.registerNumber },
      { key: "name", label: "Name", getValue: (row) => row.fullName },
      { key: "group", label: groupHeader, getValue: (row) => row.groupLabel },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [groupHeader],
  );

  return (
    <>
      <IssmDataTable
        tableId={tableId}
        className="lead-desk-datatable"
        columnSort={false}
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search register number or name…"
        emptyMessage={emptyMessage}
        tableClassName="min-w-[640px]"
        renderRow={(row) => (
          <>
            <td>{row.registerNumber}</td>
            <td>{row.fullName}</td>
            <td className="max-w-[280px] truncate">{row.groupLabel}</td>
            <td className="academic-col-actions">
              <AcademicIconActions>
                <AcademicIconAction
                  label={`View ${row.fullName}`}
                  icon="view"
                  data-action="VIEW"
                  data-record-id={row.id}
                  onClick={() => setViewId(row.id)}
                />
              </AcademicIconActions>
            </td>
          </>
        )}
      />
      {viewId ? <StudentQuickViewModal studentId={viewId} onClose={() => setViewId(null)} /> : null}
    </>
  );
}
