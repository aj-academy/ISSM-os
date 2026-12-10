"use client";

import { useMemo } from "react";
import { ApplyPendingButton } from "@/components/academic-mapping/apply-pending-button";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";

export type PendingMappingDeskRow = {
  id: string;
  studentLabel: string;
  placementLabel: string;
};

export function PendingMappingsDeskTable({ rows }: { rows: PendingMappingDeskRow[] }) {
  const columns = useMemo<IssmDataTableColumn<PendingMappingDeskRow>[]>(
    () => [
      { key: "student", label: "Student", getValue: (row) => row.studentLabel },
      { key: "placement", label: "Resolved placement", getValue: (row) => row.placementLabel },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  return (
    <IssmDataTable
      tableId="academics-pending-mappings"
      className="lead-desk-datatable"
      columnSort={false}
      rows={rows}
      columns={columns}
      getRowKey={(row) => row.id}
      searchPlaceholder="Search student or placement…"
      emptyMessage="No pending academic mappings."
      tableClassName="min-w-[720px]"
      renderRow={(row) => (
        <>
          <td>{row.studentLabel}</td>
          <td className="max-w-[360px] truncate">{row.placementLabel}</td>
          <td className="academic-col-actions">
            <ApplyPendingButton rowId={row.id} />
          </td>
        </>
      )}
    />
  );
}
