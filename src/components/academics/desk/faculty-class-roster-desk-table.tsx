"use client";

import { useMemo } from "react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";

export type FacultyClassRosterRow = {
  id: string;
  registerNumber: string;
  fullName: string;
};

export function FacultyClassRosterDeskTable({ rows }: { rows: FacultyClassRosterRow[] }) {
  const columns = useMemo<IssmDataTableColumn<FacultyClassRosterRow>[]>(
    () => [
      { key: "register", label: "Register no.", getValue: (row) => row.registerNumber },
      { key: "name", label: "Name", getValue: (row) => row.fullName },
    ],
    [],
  );

  return (
    <IssmDataTable
      tableId="faculty-class-roster"
      className="lead-desk-datatable"
      columnSort={false}
      rows={rows}
      columns={columns}
      getRowKey={(row) => row.id}
      searchPlaceholder="Search register number or name…"
      emptyMessage="No students are enrolled in this class yet."
      tableClassName="min-w-[480px]"
      renderRow={(row) => (
        <>
          <td>{row.registerNumber}</td>
          <td>{row.fullName}</td>
        </>
      )}
    />
  );
}
