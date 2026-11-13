"use client";

import { useMemo, useState } from "react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { PlacementEmptyState } from "@/components/placement/placement-ui";
import { PlacementStatusBadge } from "@/components/placement/placement-status-badge";
import { PLACEMENT_FILTER_SELECT, PLACEMENT_TD } from "@/components/placement/placement-table";

export type CandidatePoolRow = {
  student_id: string;
  register_number: string;
  full_name: string;
  programme_name: string | null;
};

export function CandidatePoolTable({
  rows,
  eligibleIds,
  manualIds,
}: {
  driveId: string;
  rows: CandidatePoolRow[];
  eligibleIds: string[];
  manualIds: string[];
}) {
  const [programme, setProgramme] = useState("ALL");
  const eligible = useMemo(() => new Set(eligibleIds), [eligibleIds]);
  const manual = useMemo(() => new Set(manualIds), [manualIds]);
  const programmes = useMemo(
    () =>
      [...new Set(rows.map((row) => row.programme_name).filter((name): name is string => Boolean(name)))].sort(),
    [rows],
  );
  const programmeRows = useMemo(
    () => (programme === "ALL" ? rows : rows.filter((row) => row.programme_name === programme)),
    [programme, rows],
  );
  const columns = useMemo<IssmDataTableColumn<CandidatePoolRow>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.full_name} ${row.register_number}`,
      },
      {
        key: "programme",
        label: "Programme",
        getValue: (row) => row.programme_name ?? "",
      },
      {
        key: "status",
        label: "Status",
        sortable: false,
        getValue: (row) =>
          [eligible.has(row.student_id) ? "Eligible" : "", manual.has(row.student_id) ? "Manual" : ""]
            .filter(Boolean)
            .join(" "),
      },
    ],
    [eligible, manual],
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--issm-muted)]">{rows.length} students</p>
      <label className="block max-w-[180px] text-sm">
        <span className="sr-only">Programme</span>
        <select
          value={programme}
          className={PLACEMENT_FILTER_SELECT}
          aria-label="Programme"
          onChange={(event) => setProgramme(event.target.value)}
        >
          <option value="ALL">Programme</option>
          {programmes.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {rows.length === 0 ? (
        <PlacementEmptyState title="No students added yet." />
      ) : (
        <div className="issm-placements-directory">
          <IssmDataTable
            tableId="placement-candidate-pool"
            rows={programmeRows}
            columns={columns}
            getRowKey={(row) => row.student_id}
            emptyMessage="No students added yet."
            searchPlaceholder="Search students"
            tableClassName="min-w-[720px]"
            renderRow={(row) => (
              <>
                <td className={PLACEMENT_TD}>
                  <div className="font-medium text-[var(--issm-navy)]">{row.full_name}</div>
                  <div className="text-xs text-[var(--issm-muted)]">{row.register_number}</div>
                </td>
                <td className={PLACEMENT_TD}>{row.programme_name || "—"}</td>
                <td className={PLACEMENT_TD}>
                  <div className="flex flex-wrap gap-1">
                    {eligible.has(row.student_id) ? (
                      <PlacementStatusBadge label="Eligible" tone="success" />
                    ) : null}
                    {manual.has(row.student_id) ? (
                      <PlacementStatusBadge label="Manual" tone="info" />
                    ) : null}
                  </div>
                </td>
              </>
            )}
          />
        </div>
      )}
    </div>
  );
}
