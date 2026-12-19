"use client";

import { useMemo } from "react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";

export type CoordinatorFacultyDeskRow = {
  facultyProfileId: string;
  employeeId: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  status: string;
  activeAssignmentCount: number;
  assignedClasses: string[];
};

export function CoordinatorFacultyDeskTable({ rows }: { rows: CoordinatorFacultyDeskRow[] }) {
  const columns = useMemo<IssmDataTableColumn<CoordinatorFacultyDeskRow>[]>(
    () => [
      {
        key: "faculty",
        label: "Faculty",
        getValue: (row) => `${row.employeeId} ${row.fullName} ${row.designation ?? ""}`,
      },
      { key: "department", label: "Department", getValue: (row) => row.department ?? "" },
      { key: "status", label: "Status", getValue: (row) => row.status },
      {
        key: "assignments",
        label: "Active assignments",
        getValue: (row) => String(row.activeAssignmentCount),
      },
      {
        key: "classes",
        label: "Subjects / classes",
        getValue: (row) => row.assignedClasses.join(" "),
      },
    ],
    [],
  );

  return (
    <IssmDataTable
      tableId="coordinator-faculty-directory"
      className="lead-desk-datatable"
      columnSort={false}
      rows={rows}
      columns={columns}
      getRowKey={(row) => row.facultyProfileId}
      searchPlaceholder="Search faculty, department…"
      emptyMessage="No faculty are available on your campus for teaching assignments yet."
      tableClassName="min-w-[720px]"
      renderRow={(row) => (
        <>
          <td className="font-medium text-[var(--issm-navy)]">
            {row.employeeId} — {row.fullName}
            {row.designation ? (
              <span className="mt-0.5 block text-[12px] font-normal text-muted-foreground">
                {row.designation}
              </span>
            ) : null}
          </td>
          <td>{row.department || "—"}</td>
          <td>{row.status}</td>
          <td>{row.activeAssignmentCount}</td>
          <td className="max-w-[360px]">
            {row.assignedClasses.length === 0 ? (
              <span className="text-muted-foreground">No active teaching assignments</span>
            ) : (
              <ul className="space-y-1 text-[12px]">
                {row.assignedClasses.slice(0, 4).map((label) => (
                  <li key={label} className="truncate">
                    {label}
                  </li>
                ))}
                {row.assignedClasses.length > 4 ? (
                  <li className="text-muted-foreground">+{row.assignedClasses.length - 4} more</li>
                ) : null}
              </ul>
            )}
          </td>
        </>
      )}
    />
  );
}
