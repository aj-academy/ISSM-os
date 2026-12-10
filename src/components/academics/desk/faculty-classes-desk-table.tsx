"use client";

import { useMemo } from "react";
import {
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";

export type FacultyClassDeskRow = {
  id: string;
  subject: string;
  classLabel: string;
};

export function FacultyClassesDeskTable({ rows }: { rows: FacultyClassDeskRow[] }) {
  const columns = useMemo<IssmDataTableColumn<FacultyClassDeskRow>[]>(
    () => [
      { key: "subject", label: "Subject", getValue: (row) => row.subject },
      { key: "class", label: "Class", getValue: (row) => row.classLabel },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  return (
    <IssmDataTable
      tableId="faculty-classes"
      className="lead-desk-datatable"
      columnSort={false}
      rows={rows}
      columns={columns}
      getRowKey={(row) => row.id}
      searchPlaceholder="Search subject or class…"
      emptyMessage="No active class assignments yet."
      tableClassName="min-w-[640px]"
      renderRow={(row) => (
        <>
          <td>{row.subject}</td>
          <td className="max-w-[360px] truncate">{row.classLabel}</td>
          <td className="academic-col-actions">
            <AcademicIconActions>
              <AcademicIconLink
                label={`Open class ${row.subject}`}
                icon="open"
                href={`/academics/faculty/classes/${row.id}`}
                data-action="OPEN"
                data-record-id={row.id}
              />
            </AcademicIconActions>
          </td>
        </>
      )}
    />
  );
}
